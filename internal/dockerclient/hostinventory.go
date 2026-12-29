// SPDX-License-Identifier: AGPL-3.0-only

package dockerclient

import (
	"cmp"
	"context"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
)

var _ agent.HostInventory = (*Client)(nil)

// defaultNetworks connect nothing by intent and are left out of host reports.
var defaultNetworks = map[string]bool{"bridge": true, "host": true, "none": true, "ingress": true, "docker_gwbridge": true}

const (
	labelService      = "com.docker.swarm.service.name"
	labelStack        = "com.docker.stack.namespace"
	labelComposeSvc   = "com.docker.compose.service"
	labelComposeStack = "com.docker.compose.project"
)

// HostContainers lists the containers of this host. Stopped tasks of a Swarm
// service are left out: Swarm keeps them after replacing them, and a dead one
// is a leftover Docker could not remove. Of all labels
// only the service and stack names are read.
func (c *Client) HostContainers(ctx context.Context) ([]agent.HostContainer, error) {
	var list []struct {
		Names  []string
		Image  string
		State  string
		Status string
		Labels map[string]string
		Ports  []struct {
			IP         string
			PublicPort uint16
			Type       string
		}
		NetworkSettings struct{ Networks map[string]struct{} }
	}
	if err := c.do(ctx, http.MethodGet, "/containers/json", url.Values{"all": {"1"}}, nil, &list, false); err != nil {
		return nil, err
	}
	out := make([]agent.HostContainer, 0, len(list))
	for _, x := range list {
		h := agent.HostContainer{
			Service: cmp.Or(x.Labels[labelService], x.Labels[labelComposeSvc]),
			Stack:   cmp.Or(x.Labels[labelStack], x.Labels[labelComposeStack]),
			State:   x.State,
		}
		if x.Labels[labelService] != "" && slices.Contains([]string{"created", "exited", "dead", "removing"}, x.State) {
			continue
		}
		if len(x.Names) > 0 {
			h.Name = strings.TrimPrefix(x.Names[0], "/")
		}
		if image, _, _ := strings.Cut(x.Image, "@"); !strings.HasPrefix(image, "sha256:") {
			h.Image = image
		}
		for _, health := range []string{"healthy", "unhealthy"} {
			if strings.Contains(x.Status, "("+health+")") {
				h.Health = health
			}
		}
		if strings.Contains(x.Status, "(health: starting)") {
			h.Health = "starting"
		}
		for _, p := range x.Ports {
			if p.PublicPort == 0 || net.ParseIP(p.IP).IsLoopback() {
				continue
			}
			port := agent.HostPort{Published: p.PublicPort, Protocol: p.Type}
			if !slices.Contains(h.Ports, port) {
				h.Ports = append(h.Ports, port)
			}
		}
		for name := range x.NetworkSettings.Networks {
			if !defaultNetworks[name] {
				h.Networks = append(h.Networks, name)
			}
		}
		slices.Sort(h.Networks)
		out = append(out, h)
	}
	slices.SortFunc(out, func(a, b agent.HostContainer) int { return cmp.Compare(a.Name, b.Name) })
	return out, nil
}

// PublishedServicePorts lists the ports Swarm services publish through the
// routing mesh. Only a manager node answers.
func (c *Client) PublishedServicePorts(ctx context.Context) ([]agent.HostServicePort, error) {
	var list []struct {
		Spec     struct{ Name string }
		Endpoint struct {
			Ports []struct {
				Protocol      string
				PublishedPort uint16
				PublishMode   string
			}
		}
	}
	if err := c.do(ctx, http.MethodGet, "/services", nil, nil, &list, false); err != nil {
		return nil, err
	}
	out := []agent.HostServicePort{}
	for _, s := range list {
		for _, p := range s.Endpoint.Ports {
			if p.PublishedPort != 0 && p.PublishMode != "host" {
				out = append(out, agent.HostServicePort{Service: s.Spec.Name, Published: p.PublishedPort, Protocol: p.Protocol})
			}
		}
	}
	slices.SortFunc(out, func(a, b agent.HostServicePort) int {
		return cmp.Or(cmp.Compare(a.Service, b.Service), cmp.Compare(a.Published, b.Published))
	})
	return out, nil
}
