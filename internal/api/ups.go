// SPDX-License-Identifier: AGPL-3.0-only

package api

import (
	"context"
	"net/http"
	"time"

	"github.com/MagicalWig34653/db-cluster-manager/internal/authz"
	"github.com/MagicalWig34653/db-cluster-manager/internal/nut"
)

// Problems a UPS reading can have; "" means the values are current.
const (
	UPSWaiting     = "waiting"     // not read yet
	UPSUnreachable = "unreachable" // the server does not answer
	UPSAccess      = "access"      // the server refuses reading
	UPSStale       = "stale"       // the server has no current values
	UPSMissing     = "missing"     // the server no longer offers this UPS
	UPSCertificate = "certificate" // the server certificate changed
	UPSTLSRefused  = "tls_refused" // the server no longer offers encryption
	UPSProtocol    = "protocol"    // the answer is not the NUT protocol
)

// Reasons of a refused UPS server change (HTTP 409).
const (
	ReasonUPSPlaintext        = "plaintext_password"
	ReasonUPSPasswordRequired = "password_required"
	ReasonUPSDuplicate        = "duplicate_server"
)

// UPSDevice is one UPS of a server as configured.
type UPSDevice struct {
	// Name is the name on the NUT server.
	Name  string `json:"name"`
	Label string `json:"label"`
	// Servers names the machines this UPS powers.
	Servers []string `json:"servers"`
}

// UPSReading is the last reading of a UPS. Absent values are unknown.
type UPSReading struct {
	Problem        string     `json:"problem,omitempty"`
	Power          nut.Power  `json:"power"`
	BatteryLow     bool       `json:"batteryLow,omitempty"`
	BatteryReplace bool       `json:"batteryReplace,omitempty"`
	Charge         *float64   `json:"charge,omitempty"`
	RuntimeSeconds *float64   `json:"runtimeSeconds,omitempty"`
	Load           *float64   `json:"load,omitempty"`
	ObservedAt     *time.Time `json:"observedAt,omitempty"`
}

// UPSView is a configured UPS with its last reading.
type UPSView struct {
	UPSDevice
	Status UPSReading `json:"status"`
}

// UPSServer is a NUT server. The password is write-only and never appears.
type UPSServer struct {
	ID          string `json:"id"`
	Host        string `json:"host"`
	Port        int    `json:"port"`
	Username    string `json:"username,omitempty"`
	PasswordSet bool   `json:"passwordSet"`
	// Encrypted reports whether the connection used TLS when it was saved.
	Encrypted bool      `json:"encrypted"`
	UPS       []UPSView `json:"ups"`
	// CanUpdate and CanDelete say what the asking account may do; set by the
	// list only.
	CanUpdate bool `json:"canUpdate,omitempty"`
	CanDelete bool `json:"canDelete,omitempty"`
}

// UPSList is the answer of GET /ups.
type UPSList struct {
	Items     []UPSServer `json:"items"`
	CanCreate bool        `json:"canCreate"`
}

// UPSConnection addresses a NUT server. Password nil keeps the stored one,
// "" removes it.
type UPSConnection struct {
	Host     string  `json:"host"`
	Port     int     `json:"port"`
	Username string  `json:"username,omitempty"`
	Password *string `json:"password,omitempty"`
	// AllowPlaintext accepts that the password travels unencrypted to a
	// server without TLS.
	AllowPlaintext bool `json:"allowPlaintext,omitempty"`
	// TrustNewCertificate accepts a certificate other than the one remembered
	// for this address.
	TrustNewCertificate bool `json:"trustNewCertificate,omitempty"`
}

// UPSServerInput creates or changes a server.
type UPSServerInput struct {
	UPSConnection
	UPS []UPSDevice `json:"ups"`
}

// UPSProbeInput asks what a server offers; ID names a stored server whose
// password may be reused.
type UPSProbeInput struct {
	UPSConnection
	ID string `json:"id,omitempty"`
}

// UPSProbe is the answer of a probe. Problem is one of the UPS problem
// codes and then UPS is empty.
type UPSProbe struct {
	Problem   string    `json:"problem,omitempty"`
	Encrypted bool      `json:"encrypted"`
	UPS       []nut.UPS `json:"ups"`
}

// UPSServers manages NUT servers. All reading of the devices is read-only.
type UPSServers interface {
	List(context.Context) ([]UPSServer, error)
	Probe(context.Context, authz.Subject, UPSProbeInput) (UPSProbe, error)
	Create(context.Context, authz.Subject, UPSServerInput) (UPSServer, error)
	Update(context.Context, authz.Subject, string, UPSServerInput) (UPSServer, error)
	Delete(context.Context, authz.Subject, string) error
}

func upsResource(id string) authz.Resource {
	return authz.Resource{Type: authz.ResourceUPS, Scope: authz.Global, ID: id}
}

func (s *server) upsEndpoints() []endpoint {
	resolve := func(r *http.Request) (authz.Resource, any, error) {
		return upsResource(r.PathValue("id")), nil, nil
	}
	return []endpoint{
		{method: "GET", path: "/ups", access: accessFiltered, handle: s.handleUPSList},
		{method: "POST", path: "/ups", access: accessPermission, action: authz.ActionCreate, resolve: resolve, handle: s.handleUPSCreate},
		{method: "POST", path: "/ups/probe", access: accessPermission, action: authz.ActionCreate, resolve: resolve, handle: s.handleUPSProbe},
		{method: "PUT", path: "/ups/{id}", access: accessPermission, action: authz.ActionUpdate, resolve: resolve, handle: s.handleUPSUpdate},
		{method: "DELETE", path: "/ups/{id}", access: accessPermission, action: authz.ActionDelete, resolve: resolve, handle: s.handleUPSDelete},
	}
}

func (s *server) upsReady(w http.ResponseWriter) bool {
	if s.cfg.UPS == nil {
		writeError(w, http.StatusServiceUnavailable, errUnavailable)
		return false
	}
	return true
}

func (s *server) handleUPSList(w http.ResponseWriter, r *http.Request, c *caller) {
	if !s.upsReady(w) {
		return
	}
	items, err := s.cfg.UPS.List(r.Context())
	if err != nil {
		s.writeServiceError(w, r, err)
		return
	}
	items = authz.Filter(s.cfg.Authorizer, c.subject, authz.ActionRead, items, func(u UPSServer) authz.Resource { return upsResource(u.ID) })
	may := func(a authz.Action, id string) bool {
		return s.cfg.Authorizer.Check(c.subject, a, upsResource(id)).Allowed
	}
	for i := range items {
		items[i].CanUpdate, items[i].CanDelete = may(authz.ActionUpdate, items[i].ID), may(authz.ActionDelete, items[i].ID)
	}
	if items == nil {
		items = []UPSServer{}
	}
	writeJSON(w, http.StatusOK, UPSList{Items: items, CanCreate: may(authz.ActionCreate, "")})
}

func (s *server) handleUPSProbe(w http.ResponseWriter, r *http.Request, c *caller) {
	var in UPSProbeInput
	if !s.upsReady(w) || !decodeJSON(w, r, &in, false) {
		return
	}
	// Reusing a stored password needs the right to change that server.
	if in.ID != "" && !s.cfg.Authorizer.Check(c.subject, authz.ActionUpdate, upsResource(in.ID)).Allowed {
		writeError(w, http.StatusForbidden, errForbidden)
		return
	}
	out, err := s.cfg.UPS.Probe(r.Context(), c.subject, in)
	if err != nil {
		s.writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) handleUPSCreate(w http.ResponseWriter, r *http.Request, c *caller) {
	var in UPSServerInput
	if !s.upsReady(w) || !decodeJSON(w, r, &in, false) {
		return
	}
	out, err := s.cfg.UPS.Create(r.Context(), c.subject, in)
	if err != nil {
		s.writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *server) handleUPSUpdate(w http.ResponseWriter, r *http.Request, c *caller) {
	var in UPSServerInput
	if !s.upsReady(w) || !decodeJSON(w, r, &in, false) {
		return
	}
	out, err := s.cfg.UPS.Update(r.Context(), c.subject, r.PathValue("id"), in)
	if err != nil {
		s.writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *server) handleUPSDelete(w http.ResponseWriter, r *http.Request, c *caller) {
	if !s.upsReady(w) {
		return
	}
	if err := s.cfg.UPS.Delete(r.Context(), c.subject, r.PathValue("id")); err != nil {
		s.writeServiceError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
