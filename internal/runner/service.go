// SPDX-License-Identifier: AGPL-3.0-only

package runner

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
	"github.com/MagicalWig34653/db-cluster-manager/internal/orchestrate"
	"github.com/MagicalWig34653/db-cluster-manager/internal/service"
)

// Operation kinds of service plans.
const (
	OpServiceCreate = "service/create"
	OpServiceDelete = "service/delete"
	OpServiceUpdate = "service/update"
)

// CondServiceHealthy holds when every desired task of the service named by
// Target (the service ID) runs, judged by its type from observed Swarm
// task state (manager RoutingChecker; fails closed without a Swarm view).
const CondServiceHealthy = "service-healthy"

// CondServiceHealthyFor holds once CondServiceHealthy has held without
// interruption for Seconds (the canary hold). A service that stops being
// healthy during the hold makes the checker fail the gate
// (ErrConditionFatal) instead of waiting.
const CondServiceHealthyFor = "service-healthy-for"

// ServiceBindings supply the facts a service plan does not contain.
type ServiceBindings struct {
	OpID           string
	InstallationID string
	// VolumeBase is the agent's volume base; a volume root is VolumeBase/<volume>.
	VolumeBase string
	// TokenIDs maps a volume name to the single-use new-identity token the
	// manager issued for its init-identity step.
	TokenIDs map[string]string
	// StepTimeout and MaxRetries apply to every step.
	StepTimeout time.Duration
	MaxRetries  int
	// ServiceHost is the host ID of the agent that runs Swarm service
	// commands (a Swarm manager node). Empty keeps the step's own host.
	ServiceHost string
}

// FromServicePlan converts a service plan into an Operation. It is pure
// data conversion. A plan with blockers is refused (service.ErrNotExecutable)
// so it can be previewed but never started. Configs are created before
// the services that reference them.
func FromServicePlan(p service.Plan, b ServiceBindings) (Operation, error) {
	if p.Delegated() || p.Type == service.TypeGalera {
		// Galera plans keep their own conversion and its refusals (approval
		// for recovery, no unknown plan kinds): FromGaleraPlan.
		return Operation{}, fmt.Errorf("%w: a galera plan runs only through the cluster flows (FromGaleraPlan)", ErrInvalidOperation)
	}
	if !p.Executable() {
		return Operation{}, fmt.Errorf("%w: %s", service.ErrNotExecutable, strings.Join(p.Blockers, "; "))
	}
	var kind string
	switch p.Kind {
	case service.PlanCreate:
		kind = OpServiceCreate
	case service.PlanDelete:
		kind = OpServiceDelete
	case service.PlanUpdate:
		kind = OpServiceUpdate
	default:
		return Operation{}, fmt.Errorf("%w: service plan kind %q", ErrInvalidOperation, p.Kind)
	}
	if b.OpID == "" || b.InstallationID == "" || b.VolumeBase == "" || p.ServiceID == "" {
		return Operation{}, fmt.Errorf("%w: OpID, InstallationID, VolumeBase and plan ServiceID required", ErrInvalidOperation)
	}
	op := Operation{ID: b.OpID, Kind: kind, Locks: []string{"service/" + p.ServiceID}}
	for _, ps := range p.Steps {
		s, err := convertServiceStep(p, ps, b)
		if err != nil {
			return Operation{}, fmt.Errorf("step %s: %w", ps.ID, err)
		}
		op.Steps = append(op.Steps, s)
	}
	if err := op.Validate(); err != nil {
		return Operation{}, err
	}
	return op, nil
}

func convertServiceStep(p service.Plan, ps service.Step, b ServiceBindings) (Step, error) {
	s := Step{ID: ps.ID, Target: ps.HostID, Timeout: b.StepTimeout, MaxRetries: b.MaxRetries, Note: ps.Note}
	for _, a := range ps.After {
		s.Preconditions = append(s.Preconditions, Condition{Kind: CondStepSucceeded, StepID: a})
	}
	root := func() string { return filepath.Join(b.VolumeBase, ps.Volume) }
	identity := func() agent.Identity {
		return agent.Identity{InstallationID: b.InstallationID, ClusterID: p.ServiceID, NodeUUID: ps.NodeUUID}
	}
	var args any
	switch ps.Kind {
	case service.StepCreateConfig:
		var found bool
		for _, a := range p.Artifacts {
			if a.Name == ps.Artifact {
				if a.Secret {
					return Step{}, fmt.Errorf("%w: secret config artifact refused", ErrInvalidOperation)
				}
				args = agent.ConfigSpec{Name: ps.Config, Data: []byte(a.Content), Labels: map[string]string{agent.LabelCluster: p.ServiceID, agent.LabelNode: "config"}}
				found = true
				break
			}
		}
		if !found {
			return Step{}, fmt.Errorf("%w: missing config artifact", ErrInvalidOperation)
		}
		s.Command = agent.KindCreateConfig
	case service.StepRemoveConfig:
		s.Command, args = agent.KindRemoveConfig, agent.RemoveConfigArgs{Config: ps.Config, ClusterID: p.ServiceID}
		s.RetryCodes = []agent.Code{agent.CodeConfigInUse}
	case service.StepCreateVolume:
		s.Command, args = KindCreateVolume, CreateVolumeArgs{Volume: ps.Volume, VolumeRoot: root(),
			Labels: map[string]string{agent.LabelCluster: p.ServiceID, agent.LabelNode: ps.NodeUUID}}
	case service.StepInitIdentity:
		tok := b.TokenIDs[ps.Volume]
		if tok == "" {
			return Step{}, fmt.Errorf("%w: no identity token for volume %s", ErrInvalidOperation, ps.Volume)
		}
		s.Command, args = agent.KindInitIdentity, agent.InitIdentityArgs{VolumeRoot: root(),
			Token: agent.NewIdentityToken{TokenID: tok, Identity: identity()}}
	case service.StepCreateService:
		if ps.Spec == nil {
			return Step{}, fmt.Errorf("%w: create-service without spec", ErrInvalidOperation)
		}
		spec, err := orchestrate.ServiceToAgentSpec(*ps.Spec)
		if err != nil {
			return Step{}, err
		}
		s.Command, args = agent.KindCreateService, spec
	case service.StepUpdateService:
		if ps.Spec == nil {
			return Step{}, fmt.Errorf("%w: update-service without spec", ErrInvalidOperation)
		}
		spec, err := orchestrate.ServiceToAgentSpec(*ps.Spec)
		if err != nil {
			return Step{}, err
		}
		s.Command, args = agent.KindUpdateService, agent.UpdateServiceArgs{ServiceName: spec.Name, Spec: spec}
	case service.StepAwaitUpdate:
		s.Command, args = agent.KindAwaitService, agent.AwaitServiceArgs{ServiceName: ps.ServiceName}
	case service.StepCheckHealth:
		// A gate: no command; the checker judges the observed tasks.
		s.Target = ""
		s.Preconditions = append(s.Preconditions, Condition{Kind: CondServiceHealthy, Target: p.ServiceID})
		return s, nil
	case service.StepHoldHealthy:
		// A gate like check-health; one poll waits at least the runner's
		// base backoff (1s by default), so the extra polls cover the hold.
		s.Target = ""
		s.MaxRetries += ps.HoldSeconds
		s.Preconditions = append(s.Preconditions, Condition{Kind: CondServiceHealthyFor, Target: p.ServiceID, Seconds: ps.HoldSeconds})
		return s, nil
	case service.StepRemoveService:
		s.Command, args = agent.KindRemoveClusterService, agent.RemoveClusterServiceArgs{ServiceName: ps.ServiceName, ClusterID: ps.ServiceID}
	case service.StepRemoveVolume:
		s.Command, args = agent.KindRemoveVolume, agent.RemoveVolumeArgs{VolumeID: ps.Volume, VolumeRoot: root(),
			Expected: identity(), MissingOK: true, AllowUnmarked: true}
		s.RetryCodes = []agent.Code{agent.CodeVolumeInUse}
	default:
		return Step{}, fmt.Errorf("%w: step kind %q has no agent command", ErrInvalidOperation, ps.Kind)
	}
	switch ps.Kind {
	case service.StepCreateConfig, service.StepRemoveConfig, service.StepCreateService, service.StepRemoveService, service.StepUpdateService, service.StepAwaitUpdate:
		if b.ServiceHost != "" {
			s.Target = b.ServiceHost
		}
	}
	if s.Target == "" {
		return Step{}, fmt.Errorf("%w: step without host", ErrInvalidOperation)
	}
	raw, err := json.Marshal(args)
	if err != nil {
		return Step{}, fmt.Errorf("encode args: %w", err)
	}
	s.Args = raw
	return s, nil
}
