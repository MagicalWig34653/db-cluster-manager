// SPDX-License-Identifier: AGPL-3.0-only

package manager

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/authz"
	"github.com/MagicalWig34653/db-cluster-manager/internal/collect"
	"github.com/MagicalWig34653/db-cluster-manager/internal/metastore"
	"github.com/MagicalWig34653/db-cluster-manager/internal/metrics"
	"github.com/MagicalWig34653/db-cluster-manager/internal/nut"
)

// Collections of the NUT servers. Passwords are sealed in CollUPSSecrets.
const (
	CollUPSServers = "ups-servers"
	CollUPSSecrets = "ups-secrets"
)

const (
	maxUPSServers = 32
	upsTimeout    = 4 * time.Second
)

type upsServerRecord struct {
	ID             string          `json:"id"`
	Host           string          `json:"host"`
	Port           int             `json:"port"`
	Username       string          `json:"username,omitempty"`
	PasswordSet    bool            `json:"passwordSet,omitempty"`
	AllowPlaintext bool            `json:"allowPlaintext,omitempty"`
	Encrypted      bool            `json:"encrypted,omitempty"`
	Pin            string          `json:"pin,omitempty"`
	UPS            []api.UPSDevice `json:"ups"`
}

// UPSService manages NUT servers and holds the last reading of their UPS
// devices. It only ever reads from a server (internal/nut has no other
// commands). The readings are memory of the leading manager, filled by the
// monitoring poll.
type UPSService struct {
	Svc    *Service
	Keys   KeyProvider
	Logger *slog.Logger

	mu       sync.RWMutex
	readings map[string]api.UPSReading // by upsKey
}

var _ api.UPSServers = (*UPSService)(nil)

func upsKeyOf(server, name string) string { return server + "." + name }

func (u *UPSService) log() *slog.Logger {
	if u.Logger != nil {
		return u.Logger
	}
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func (u *UPSService) records(opts ...ReadOption) ([]upsServerRecord, error) {
	docs, err := List[upsServerRecord](u.Svc.store, CollUPSServers, opts...)
	if err != nil {
		return nil, err
	}
	out := make([]upsServerRecord, 0, len(docs))
	for _, d := range docs {
		out = append(out, d.Value)
	}
	return out, nil
}

func (u *UPSService) view(r upsServerRecord) api.UPSServer {
	u.mu.RLock()
	defer u.mu.RUnlock()
	out := api.UPSServer{ID: r.ID, Host: r.Host, Port: r.Port, Username: r.Username,
		PasswordSet: r.PasswordSet, Encrypted: r.Encrypted, UPS: []api.UPSView{}}
	for _, d := range r.UPS {
		st, ok := u.readings[upsKeyOf(r.ID, d.Name)]
		if !ok {
			st = api.UPSReading{Problem: api.UPSWaiting, Power: nut.PowerUnknown}
		}
		out.UPS = append(out.UPS, api.UPSView{UPSDevice: d, Status: st})
	}
	return out
}

// List implements api.UPSServers.
func (u *UPSService) List(context.Context) ([]api.UPSServer, error) {
	recs, err := u.records()
	if err != nil {
		return nil, MapCommandError(err)
	}
	out := make([]api.UPSServer, 0, len(recs))
	for _, r := range recs {
		out = append(out, u.view(r))
	}
	return out, nil
}

var hostName = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9._-]{0,252})$`)

func cleanText(s string, max int) bool {
	return utf8.RuneCountInString(s) <= max && !strings.ContainsFunc(s, unicode.IsControl)
}

func validConnection(c *api.UPSConnection) error {
	c.Host, c.Username = strings.TrimSpace(c.Host), strings.TrimSpace(c.Username)
	if c.Port == 0 {
		c.Port = nut.DefaultPort
	}
	if (!hostName.MatchString(c.Host) && net.ParseIP(c.Host) == nil) || c.Port < 1 || c.Port > 65535 ||
		!nut.ValidCredential(c.Username) || (c.Password != nil && !nut.ValidCredential(*c.Password)) {
		return api.ErrInvalidInput
	}
	return nil
}

func validDevices(in []api.UPSDevice) ([]api.UPSDevice, error) {
	if len(in) == 0 || len(in) > 64 {
		return nil, api.ErrInvalidInput
	}
	seen := map[string]bool{}
	out := make([]api.UPSDevice, 0, len(in))
	for _, d := range in {
		d.Label = strings.TrimSpace(d.Label)
		if d.Label == "" {
			d.Label = d.Name
		}
		if !nut.ValidName(d.Name) || seen[d.Name] || !cleanText(d.Label, 64) || len(d.Servers) > 64 {
			return nil, api.ErrInvalidInput
		}
		seen[d.Name] = true
		servers := []string{}
		for _, s := range d.Servers {
			if s = strings.TrimSpace(s); !cleanText(s, 64) {
				return nil, api.ErrInvalidInput
			}
			if s != "" && !slices.Contains(servers, s) {
				servers = append(servers, s)
			}
		}
		d.Servers = servers
		out = append(out, d)
	}
	return out, nil
}

// upsSecret is sealed together with the destination it was entered for, so a
// record that points elsewhere cannot take it along.
type upsSecret struct {
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Username string `json:"username"`
	Password string `json:"password"`
}

func (u *UPSService) password(rec upsServerRecord) (string, error) {
	if u.Keys == nil {
		return "", ErrNoKey
	}
	v, ok, err := GetSealed[upsSecret](u.Svc.store, u.Keys, CollUPSSecrets, rec.ID, Consistent())
	if err != nil {
		return "", err
	}
	if !ok {
		return "", errors.New("manager: stored UPS password missing")
	}
	if v.Host != rec.Host || v.Port != rec.Port || v.Username != rec.Username {
		return "", errors.New("manager: stored UPS password belongs to another address")
	}
	return v.Password, nil
}

// connection resolves what to connect with. A stored password is reused only
// for the same host, port and user name, so that the right to change a server
// never turns into reading its password on another one. The remembered
// certificate stays valid for its address until the user accepts another one.
func (u *UPSService) connection(c api.UPSConnection, prev *upsServerRecord) (o nut.Options, reused bool, err error) {
	o = nut.Options{Host: c.Host, Port: c.Port, Username: c.Username, AllowPlaintext: c.AllowPlaintext, Timeout: upsTimeout}
	if prev != nil && prev.Host == c.Host && prev.Port == c.Port && !c.TrustNewCertificate {
		o.Pin = prev.Pin
	}
	switch {
	case c.Password != nil:
		o.Password = *c.Password
	case prev != nil && prev.PasswordSet:
		// Another certificate never gets the stored password: it is typed again.
		if prev.Host != c.Host || prev.Port != c.Port || prev.Username != c.Username || c.TrustNewCertificate {
			return o, false, api.ConflictReason(api.ReasonUPSPasswordRequired)
		}
		if o.Password, err = u.password(*prev); err != nil {
			return o, false, err
		}
		reused = true
		o.AllowPlaintext = o.AllowPlaintext || prev.AllowPlaintext
	}
	return o, reused, nil
}

func upsProblem(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, nut.ErrAccess):
		return api.UPSAccess
	case errors.Is(err, nut.ErrStale):
		return api.UPSStale
	case errors.Is(err, nut.ErrUnknownUPS):
		return api.UPSMissing
	case errors.Is(err, nut.ErrCertificateChanged):
		return api.UPSCertificate
	case errors.Is(err, nut.ErrTLSRefused):
		return api.UPSTLSRefused
	case errors.Is(err, nut.ErrProtocol):
		return api.UPSProtocol
	}
	return api.UPSUnreachable
}

func (u *UPSService) leader() error {
	if l := u.Svc.Current(); l == nil || !l.Valid() {
		return ErrNotLeader
	}
	return nil
}

func (u *UPSService) stored(id string) (*upsServerRecord, uint64, error) {
	v, ok, err := Get[upsServerRecord](u.Svc.store, CollUPSServers, id, Consistent())
	if err != nil {
		return nil, 0, MapCommandError(err)
	}
	if !ok {
		return nil, 0, api.ErrNotFound
	}
	return &v.Value, v.Version, nil
}

// probe connects once and lists the devices. encrypted and pin describe the
// connection.
func probe(ctx context.Context, o nut.Options) (upses []nut.UPS, encrypted bool, pin string, err error) {
	c, err := nut.Dial(ctx, o)
	if err != nil {
		return nil, false, "", err
	}
	defer func() { _ = c.Close() }()
	upses, err = c.List()
	return upses, c.Encrypted(), c.Fingerprint(), err
}

// Probe implements api.UPSServers.
func (u *UPSService) Probe(ctx context.Context, _ authz.Subject, in api.UPSProbeInput) (api.UPSProbe, error) {
	out := api.UPSProbe{UPS: []nut.UPS{}}
	if err := validConnection(&in.UPSConnection); err != nil {
		return out, err
	}
	var prev *upsServerRecord
	if in.ID != "" {
		var err error
		if prev, _, err = u.stored(in.ID); err != nil {
			return out, err
		}
	}
	o, _, err := u.connection(in.UPSConnection, prev)
	if err != nil {
		return out, MapCommandError(err)
	}
	upses, encrypted, _, err := probe(ctx, o)
	out.Encrypted = encrypted
	if err != nil {
		if errors.Is(err, nut.ErrAccess) && o.Password != "" && !encrypted && !o.AllowPlaintext {
			return out, api.ConflictReason(api.ReasonUPSPlaintext)
		}
		out.Problem = upsProblem(err)
		return out, nil
	}
	out.UPS = append(out.UPS, upses...)
	return out, nil
}

// Create implements api.UPSServers.
func (u *UPSService) Create(ctx context.Context, actor authz.Subject, in api.UPSServerInput) (api.UPSServer, error) {
	return u.save(ctx, actor, "", in)
}

// Update implements api.UPSServers.
func (u *UPSService) Update(ctx context.Context, actor authz.Subject, id string, in api.UPSServerInput) (api.UPSServer, error) {
	if id == "" {
		return api.UPSServer{}, api.ErrNotFound
	}
	return u.save(ctx, actor, id, in)
}

func (u *UPSService) save(ctx context.Context, actor authz.Subject, id string, in api.UPSServerInput) (api.UPSServer, error) {
	var none api.UPSServer
	if err := u.leader(); err != nil {
		return none, MapCommandError(err)
	}
	if err := validConnection(&in.UPSConnection); err != nil {
		return none, err
	}
	devices, err := validDevices(in.UPS)
	if err != nil {
		return none, err
	}
	var prev *upsServerRecord
	var version uint64
	if id != "" {
		if prev, version, err = u.stored(id); err != nil {
			return none, err
		}
	}
	all, err := u.records(Consistent())
	if err != nil {
		return none, MapCommandError(err)
	}
	for _, r := range all {
		if r.ID != id && strings.EqualFold(r.Host, in.Host) && r.Port == in.Port {
			return none, api.ConflictReason(api.ReasonUPSDuplicate)
		}
	}
	if id == "" && len(all) >= maxUPSServers {
		return none, api.ErrInvalidInput
	}
	o, reused, err := u.connection(in.UPSConnection, prev)
	if err != nil {
		return none, MapCommandError(err)
	}
	rec := upsServerRecord{ID: id, Host: in.Host, Port: in.Port, Username: in.Username,
		PasswordSet: o.Password != "", AllowPlaintext: o.Password != "" && o.AllowPlaintext, UPS: devices}
	if rec.ID == "" {
		rec.ID = newID("nut")
	}
	// Renaming a device or reassigning machines needs no contact with the
	// server; a new address or password does.
	unchanged := prev != nil && in.Password == nil && prev.Host == in.Host && prev.Port == in.Port && prev.Username == in.Username
	if unchanged {
		rec.Encrypted, rec.Pin = prev.Encrypted, prev.Pin
	}
	if !unchanged || !reused || in.TrustNewCertificate {
		_, encrypted, pin, err := probe(ctx, o)
		if err != nil {
			if errors.Is(err, nut.ErrAccess) && o.Password != "" && !encrypted && !o.AllowPlaintext {
				return none, api.ConflictReason(api.ReasonUPSPlaintext)
			}
			if !unchanged {
				return none, api.ConflictReason(upsProblem(err))
			}
		} else {
			if o.Password != "" && !encrypted && !o.AllowPlaintext {
				return none, api.ConflictReason(api.ReasonUPSPlaintext)
			}
			rec.Encrypted, rec.Pin = encrypted, pin
		}
	}

	var ops []metastore.DocOp
	op, err := PutOp(CollUPSServers, rec.ID, rec, IfVersion(version))
	if err != nil {
		return none, err
	}
	ops = append(ops, op)
	switch {
	case rec.PasswordSet && in.Password != nil:
		if u.Keys == nil {
			return none, MapCommandError(ErrNoKey)
		}
		sv, err := seal(u.Keys, CollUPSSecrets, rec.ID, upsSecret{rec.Host, rec.Port, rec.Username, *in.Password})
		if err != nil {
			return none, MapCommandError(err)
		}
		op, err := PutOp(CollUPSSecrets, rec.ID, sv, nil)
		if err != nil {
			return none, err
		}
		ops = append(ops, op)
	case !rec.PasswordSet && prev != nil && prev.PasswordSet:
		ops = append(ops, metastore.DocOp{Collection: CollUPSSecrets, Key: rec.ID, Delete: true})
	}
	if _, err := u.Svc.store.Txn(ops...); err != nil {
		return none, MapCommandError(err)
	}
	verb := "added"
	if id != "" {
		verb = "changed"
	}
	u.Svc.recordEvent("", "", api.SeverityInfo, fmt.Sprintf("%s %s the NUT server %s", actor.ID, verb, rec.Host))
	// First reading right away, so the overview does not start empty.
	u.store(rec, u.read(ctx, rec, time.Now()))
	return u.view(rec), nil
}

// Delete implements api.UPSServers.
func (u *UPSService) Delete(_ context.Context, actor authz.Subject, id string) error {
	if err := u.leader(); err != nil {
		return MapCommandError(err)
	}
	prev, version, err := u.stored(id)
	if err != nil {
		return err
	}
	ops := []metastore.DocOp{{Collection: CollUPSServers, Key: id, Delete: true, IfVersion: IfVersion(version)}}
	if prev.PasswordSet {
		ops = append(ops, metastore.DocOp{Collection: CollUPSSecrets, Key: id, Delete: true})
	}
	if _, err := u.Svc.store.Txn(ops...); err != nil {
		return MapCommandError(err)
	}
	u.mu.Lock()
	for _, d := range prev.UPS {
		delete(u.readings, upsKeyOf(id, d.Name))
	}
	u.mu.Unlock()
	u.Svc.recordEvent("", "", api.SeverityInfo, fmt.Sprintf("%s removed the NUT server %s", actor.ID, prev.Host))
	return nil
}

// read asks one server for all its configured devices.
func (u *UPSService) read(ctx context.Context, rec upsServerRecord, now time.Time) []api.UPSReading {
	out := make([]api.UPSReading, len(rec.UPS))
	fail := func(from int, err error) []api.UPSReading {
		for i := from; i < len(out); i++ {
			out[i] = api.UPSReading{Problem: upsProblem(err), Power: nut.PowerUnknown, ObservedAt: &now}
		}
		return out
	}
	o := nut.Options{Host: rec.Host, Port: rec.Port, Username: rec.Username, AllowPlaintext: rec.AllowPlaintext, Pin: rec.Pin, Timeout: upsTimeout}
	if rec.PasswordSet {
		pw, err := u.password(rec)
		if err != nil {
			u.log().Warn("manager: UPS password not readable", "server", rec.ID, "err", err)
			return fail(0, nut.ErrAccess)
		}
		o.Password = pw
	}
	c, err := nut.Dial(ctx, o)
	if err != nil {
		return fail(0, err)
	}
	defer func() { _ = c.Close() }()
	offered, err := c.List()
	if err != nil {
		return fail(0, err)
	}
	for i, d := range rec.UPS {
		if !slices.ContainsFunc(offered, func(x nut.UPS) bool { return x.Name == d.Name }) {
			out[i] = api.UPSReading{Problem: api.UPSMissing, Power: nut.PowerUnknown, ObservedAt: &now}
			continue
		}
		vars, err := c.Vars(d.Name)
		if errors.Is(err, nut.ErrStale) || errors.Is(err, nut.ErrUnknownUPS) || errors.Is(err, nut.ErrAccess) {
			out[i] = api.UPSReading{Problem: upsProblem(err), Power: nut.PowerUnknown, ObservedAt: &now}
			continue
		}
		if err != nil {
			return fail(i, err)
		}
		r := nut.ReadingOf(vars)
		out[i] = api.UPSReading{Power: r.Power, BatteryLow: r.BatteryLow, BatteryReplace: r.BatteryReplace,
			Charge: r.Charge, RuntimeSeconds: r.RuntimeSeconds, Load: r.Load, ObservedAt: &now}
	}
	return out
}

func (u *UPSService) store(rec upsServerRecord, readings []api.UPSReading) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.readings == nil {
		u.readings = map[string]api.UPSReading{}
	}
	for i, d := range rec.UPS {
		u.readings[upsKeyOf(rec.ID, d.Name)] = readings[i]
	}
}

// Poll reads every server in parallel, so a dead one delays nobody else, and
// returns the samples for the metric store plus the keys of all configured
// devices.
func (u *UPSService) Poll(ctx context.Context, now time.Time) ([]metrics.Entry, map[string]bool) {
	recs, err := u.records()
	if err != nil {
		u.log().Warn("manager: UPS servers not readable", "err", err)
		return nil, nil
	}
	results := make([][]api.UPSReading, len(recs))
	var wg sync.WaitGroup
	for i, rec := range recs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results[i] = u.read(ctx, rec, now)
		}()
	}
	wg.Wait()
	var out []metrics.Entry
	known := map[string]bool{}
	add := func(name, key string, v float64) {
		l, err := metrics.NewLabels(name, "ups", key)
		if err == nil {
			out = append(out, metrics.Entry{Labels: l, Sample: metrics.Sample{T: now.UnixMilli(), V: v}})
		}
	}
	flag := func(b bool) float64 {
		if b {
			return 1
		}
		return 0
	}
	for i, rec := range recs {
		u.store(rec, results[i])
		for j, d := range rec.UPS {
			key, r := upsKeyOf(rec.ID, d.Name), results[i][j]
			known[key] = true
			add(collect.MUPSUp, key, flag(r.Problem == ""))
			if r.Power != nut.PowerUnknown {
				add(collect.MUPSOnBattery, key, flag(r.Power == nut.PowerBattery))
				add(collect.MUPSBatteryLow, key, flag(r.BatteryLow))
				add(collect.MUPSBatteryReplace, key, flag(r.BatteryReplace))
			}
			for _, v := range []struct {
				name string
				v    *float64
			}{{collect.MUPSCharge, r.Charge}, {collect.MUPSRuntime, r.RuntimeSeconds}, {collect.MUPSLoad, r.Load}} {
				if v.v != nil {
					add(v.name, key, *v.v)
				}
			}
		}
	}
	u.mu.Lock()
	for k := range u.readings {
		if !known[k] {
			delete(u.readings, k)
		}
	}
	u.mu.Unlock()
	return out, known
}

// Label names a device in notifications.
func (u *UPSService) Label(key string) string {
	recs, err := u.records()
	if err != nil {
		return ""
	}
	for _, r := range recs {
		for _, d := range r.UPS {
			if upsKeyOf(r.ID, d.Name) == key {
				return d.Label
			}
		}
	}
	return ""
}
