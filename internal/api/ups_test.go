// SPDX-License-Identifier: AGPL-3.0-only

package api

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/MagicalWig34653/db-cluster-manager/internal/authz"
)

type fakeUPS struct{ calls []string }

func (f *fakeUPS) List(context.Context) ([]UPSServer, error) {
	return []UPSServer{{ID: "nut1", Host: "nut.example", Port: 3493, UPS: []UPSView{}}}, nil
}
func (f *fakeUPS) Probe(context.Context, authz.Subject, UPSProbeInput) (UPSProbe, error) {
	f.calls = append(f.calls, "probe")
	return UPSProbe{}, nil
}
func (f *fakeUPS) Create(context.Context, authz.Subject, UPSServerInput) (UPSServer, error) {
	f.calls = append(f.calls, "create")
	return UPSServer{}, nil
}
func (f *fakeUPS) Update(context.Context, authz.Subject, string, UPSServerInput) (UPSServer, error) {
	f.calls = append(f.calls, "update")
	return UPSServer{}, nil
}
func (f *fakeUPS) Delete(context.Context, authz.Subject, string) error {
	f.calls = append(f.calls, "delete")
	return nil
}

func TestUPSRights(t *testing.T) {
	cf := newControlFixture(t)
	ups := &fakeUPS{}
	cf.srv.cfg.UPS = ups
	for _, role := range []string{authz.RoleViewer, authz.RoleOperator} {
		c := cf.loggedIn(role, role, authz.Global)
		var list List[UPSServer]
		r := c.do("GET", "/api/v1/ups", nil)
		wantStatus(t, r, http.StatusOK)
		r.decode(t, &list)
		if len(list.Items) != 1 {
			t.Fatalf("%s sees %+v", role, list.Items)
		}
		body := map[string]any{"host": "nut.example", "port": 3493}
		wantError(t, c.do("POST", "/api/v1/ups", body), http.StatusForbidden, errForbidden)
		wantError(t, c.do("POST", "/api/v1/ups/probe", body), http.StatusForbidden, errForbidden)
		wantError(t, c.do("PUT", "/api/v1/ups/nut1", body), http.StatusForbidden, errForbidden)
		wantError(t, c.do("DELETE", "/api/v1/ups/nut1", nil), http.StatusForbidden, errForbidden)
	}
	if len(ups.calls) != 0 {
		t.Fatalf("refused requests reached the service: %v", ups.calls)
	}
	admin, _, _ := cf.setupAdmin("admin")
	// The list says what the account may do, so nothing is offered that fails.
	rights := func(c *client) string {
		var list struct {
			CanCreate bool        `json:"canCreate"`
			Items     []UPSServer `json:"items"`
		}
		c.do("GET", "/api/v1/ups", nil).decode(t, &list)
		return fmt.Sprint(list.CanCreate, list.Items[0].CanUpdate, list.Items[0].CanDelete)
	}
	if got := rights(cf.loggedIn("watcher", authz.RoleViewer, authz.Global)); got != "false false false" {
		t.Fatalf("viewer: %s", got)
	}
	if got := rights(admin); got != "true true true" {
		t.Fatalf("admin: %s", got)
	}
	wantStatus(t, admin.do("POST", "/api/v1/ups/probe", map[string]any{"host": "nut.example", "port": 3493, "id": "nut1"}), http.StatusOK)
	wantStatus(t, admin.do("DELETE", "/api/v1/ups/nut1", nil), http.StatusNoContent)
}
