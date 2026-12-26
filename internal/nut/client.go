// SPDX-License-Identifier: AGPL-3.0-only

// Package nut is a small read-only client for the Network UPS Tools protocol
// (upsd, TCP 3493).
//
// The only commands it can send are STARTTLS, USERNAME, PASSWORD, LIST UPS,
// LIST VAR and LOGOUT: it has no way to change a setting, run an instant
// command or force a shutdown. Everything a server answers is foreign data:
// lines, row counts, total size and time are bounded, and text is cleaned
// before it leaves the package.
package nut

import (
	"bufio"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Failure categories. Errors wrap one of these; none carries server text or
// credentials.
var (
	ErrUnreachable        = errors.New("nut: server not reachable")
	ErrProtocol           = errors.New("nut: unexpected answer")
	ErrAccess             = errors.New("nut: access denied")
	ErrStale              = errors.New("nut: values are stale")
	ErrUnknownUPS         = errors.New("nut: unknown UPS")
	ErrCertificateChanged = errors.New("nut: server certificate changed")
	ErrTLSRefused         = errors.New("nut: server no longer offers TLS")
)

// DefaultPort is the upsd port.
const DefaultPort = 3493

const (
	maxLine     = 4096
	maxBytes    = 256 << 10
	maxUPS      = 64
	maxVars     = 1024
	maxText     = 128
	defaultWait = 5 * time.Second
)

var upsName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

// ValidName reports whether s is a UPS name the client will ask about.
func ValidName(s string) bool { return upsName.MatchString(s) }

// ValidCredential reports whether s can be sent as user name or password.
func ValidCredential(s string) bool {
	return len(s) <= 256 && !strings.ContainsFunc(s, unicode.IsControl)
}

// Options describes one server.
type Options struct {
	Host     string
	Port     int // 0: DefaultPort
	Username string
	Password string
	// AllowPlaintext permits sending the credentials over an unencrypted
	// connection. Without it they are sent only after STARTTLS.
	AllowPlaintext bool
	// Pin is the SHA-256 fingerprint (hex) of the certificate seen when the
	// server was added. With a pin the connection must be encrypted with
	// that certificate, otherwise nothing is sent.
	Pin string
	// Timeout bounds the whole conversation (default 5s).
	Timeout time.Duration
}

// UPS is one device a server offers.
type UPS struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
}

// Conn is one short-lived conversation. It is not safe for concurrent use.
type Conn struct {
	conn        net.Conn
	r           *bufio.Reader
	read        int
	encrypted   bool
	fingerprint string
	login       []string // USERNAME and PASSWORD, held until the server asks
}

// Encrypted reports whether STARTTLS succeeded.
func (c *Conn) Encrypted() bool { return c.encrypted }

// Fingerprint is the SHA-256 of the server certificate, "" without TLS.
func (c *Conn) Fingerprint() string { return c.fingerprint }

// Dial connects and upgrades to TLS when the server offers it. Credentials are
// only sent once the server refuses to list without them, and on an
// unencrypted link only if allowed.
//
// upsd accepts any user name and password here and checks them only for
// commands this client does not have, so ErrAccess appears only on servers
// that restrict reading.
func Dial(ctx context.Context, o Options) (*Conn, error) {
	if !ValidCredential(o.Username) || !ValidCredential(o.Password) {
		return nil, ErrAccess
	}
	if o.Port == 0 {
		o.Port = DefaultPort
	}
	if o.Timeout <= 0 {
		o.Timeout = defaultWait
	}
	deadline := time.Now().Add(o.Timeout)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	d := net.Dialer{Deadline: deadline}
	raw, err := d.DialContext(ctx, "tcp", net.JoinHostPort(o.Host, strconv.Itoa(o.Port)))
	if err != nil {
		return nil, ErrUnreachable
	}
	c := &Conn{conn: raw, r: bufio.NewReaderSize(raw, maxLine)}
	if err := raw.SetDeadline(deadline); err != nil {
		_ = raw.Close()
		return nil, ErrUnreachable
	}
	if err := c.handshake(ctx, o); err != nil {
		_ = c.conn.Close()
		return nil, err
	}
	return c, nil
}

func (c *Conn) handshake(ctx context.Context, o Options) error {
	if _, err := io.WriteString(c.conn, "STARTTLS\n"); err != nil {
		return ErrUnreachable
	}
	answer, err := c.line()
	switch {
	case err != nil:
		return err
	case answer == "OK STARTTLS":
		if err := c.startTLS(ctx, o); err != nil {
			return err
		}
	case strings.HasPrefix(answer, "ERR "):
		// No TLS on this server.
		if o.Pin != "" {
			return ErrTLSRefused
		}
	default:
		return ErrProtocol
	}
	if !c.encrypted && !o.AllowPlaintext {
		return nil
	}
	if o.Username != "" {
		c.login = append(c.login, "USERNAME "+quote(o.Username))
	}
	if o.Password != "" {
		c.login = append(c.login, "PASSWORD "+quote(o.Password))
	}
	return nil
}

// signIn sends the held credentials once.
func (c *Conn) signIn() error {
	login := c.login
	c.login = nil
	for _, cmd := range login {
		answer, err := c.ask(cmd)
		if err != nil {
			return err
		}
		if answer != "OK" {
			return ErrProtocol
		}
	}
	return nil
}

func (c *Conn) startTLS(ctx context.Context, o Options) error {
	// Data buffered before the handshake would be taken as protected.
	if c.r.Buffered() != 0 {
		return ErrProtocol
	}
	tc := tls.Client(c.conn, &tls.Config{
		MinVersion: tls.VersionTLS12,
		// upsd certificates are usually self-signed. Trust is bound to the
		// certificate seen when the server was added (Pin), checked below
		// before anything is sent.
		InsecureSkipVerify: true, //nolint:gosec // verified by fingerprint
		VerifyConnection: func(s tls.ConnectionState) error {
			if len(s.PeerCertificates) == 0 {
				return ErrProtocol
			}
			sum := sha256.Sum256(s.PeerCertificates[0].Raw)
			c.fingerprint = hex.EncodeToString(sum[:])
			if o.Pin != "" && o.Pin != c.fingerprint {
				return ErrCertificateChanged
			}
			return nil
		},
	})
	if err := tc.HandshakeContext(ctx); err != nil {
		if errors.Is(err, ErrCertificateChanged) {
			return ErrCertificateChanged
		}
		return fmt.Errorf("%w: TLS handshake failed", ErrProtocol)
	}
	c.conn, c.r, c.encrypted = tc, bufio.NewReaderSize(tc, maxLine), true
	return nil
}

// Close says goodbye and closes the connection.
func (c *Conn) Close() error {
	_, _ = io.WriteString(c.conn, "LOGOUT\n")
	_, _ = c.r.ReadSlice('\n')
	return c.conn.Close()
}

func (c *Conn) line() (string, error) {
	b, err := c.r.ReadSlice('\n')
	if errors.Is(err, bufio.ErrBufferFull) {
		return "", ErrProtocol
	}
	if err != nil {
		return "", ErrUnreachable
	}
	if c.read += len(b); c.read > maxBytes {
		return "", ErrProtocol
	}
	return strings.TrimRight(string(b), "\r\n"), nil
}

// ask sends one command and returns the first answer line; "ERR ..." becomes
// an error.
func (c *Conn) ask(cmd string) (string, error) {
	if _, err := io.WriteString(c.conn, cmd+"\n"); err != nil {
		return "", ErrUnreachable
	}
	l, err := c.line()
	if err != nil {
		return "", err
	}
	if code, ok := strings.CutPrefix(l, "ERR "); ok {
		code, _, _ = strings.Cut(code, " ")
		switch code {
		case "ACCESS-DENIED", "INVALID-PASSWORD", "INVALID-USERNAME", "PASSWORD-REQUIRED", "USERNAME-REQUIRED":
			return "", ErrAccess
		case "DATA-STALE", "DRIVER-NOT-CONNECTED":
			return "", ErrStale
		case "UNKNOWN-UPS":
			return "", ErrUnknownUPS
		}
		return "", ErrProtocol
	}
	return l, nil
}

func (c *Conn) list(what string, limit int, row func([]string) bool) error {
	c.read = 0
	first, err := c.ask("LIST " + what)
	if errors.Is(err, ErrAccess) && len(c.login) > 0 {
		if err := c.signIn(); err != nil {
			return err
		}
		first, err = c.ask("LIST " + what)
	}
	if err != nil {
		return err
	}
	if first != "BEGIN LIST "+what {
		return ErrProtocol
	}
	for n := 0; ; n++ {
		l, err := c.line()
		if err != nil {
			return err
		}
		if l == "END LIST "+what {
			return nil
		}
		f, ok := fields(l)
		if n >= limit || !ok || !row(f) {
			return ErrProtocol
		}
	}
}

// List returns the UPS devices of the server. Devices whose name the client
// cannot ask about are left out.
func (c *Conn) List() ([]UPS, error) {
	var out []UPS
	err := c.list("UPS", maxUPS, func(f []string) bool {
		if len(f) != 3 || f[0] != "UPS" {
			return false
		}
		if ValidName(f[1]) {
			desc := clean(f[2])
			if desc == "Description unavailable" {
				desc = ""
			}
			out = append(out, UPS{Name: f[1], Description: desc})
		}
		return true
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// Vars returns the variables of one UPS.
func (c *Conn) Vars(name string) (map[string]string, error) {
	if !ValidName(name) {
		return nil, ErrUnknownUPS
	}
	out := map[string]string{}
	err := c.list("VAR "+name, maxVars, func(f []string) bool {
		if len(f) != 4 || f[0] != "VAR" || f[1] != name {
			return false
		}
		out[clean(f[2])] = clean(f[3])
		return true
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// fields splits a protocol line: words, or quoted strings with backslash
// escapes.
func fields(l string) ([]string, bool) {
	var out []string
	var b strings.Builder
	for i := 0; i < len(l); {
		switch l[i] {
		case ' ':
			i++
			continue
		case '"':
			i++
			b.Reset()
			closed := false
			for ; i < len(l); i++ {
				if l[i] == '\\' && i+1 < len(l) {
					i++
				} else if l[i] == '"' {
					closed = true
					i++
					break
				}
				b.WriteByte(l[i])
			}
			if !closed {
				return nil, false
			}
			out = append(out, b.String())
		default:
			j := strings.IndexByte(l[i:], ' ')
			if j < 0 {
				j = len(l) - i
			}
			out = append(out, l[i:i+j])
			i += j
		}
		if len(out) > 4 {
			return nil, false
		}
	}
	return out, true
}

func quote(s string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(s) + `"`
}

// clean drops control and formatting characters and bounds the length of a
// text from the server.
func clean(s string) string {
	var b strings.Builder
	n := 0
	for _, r := range strings.ToValidUTF8(s, "") {
		if !unicode.IsPrint(r) {
			continue
		}
		if n++; n > maxText {
			break
		}
		b.WriteRune(r)
	}
	return strings.TrimSpace(b.String())
}

// Power says where a UPS takes its power from.
type Power string

// Power values.
const (
	PowerLine    Power = "line"
	PowerBattery Power = "battery"
	PowerUnknown Power = "unknown"
)

// Reading is what the manager shows of one UPS. Nil values are unknown.
type Reading struct {
	Power          Power
	BatteryLow     bool
	BatteryReplace bool
	Charge         *float64 // percent
	RuntimeSeconds *float64
	Load           *float64 // percent
}

// ReadingOf interprets the variables of a UPS.
func ReadingOf(v map[string]string) Reading {
	r := Reading{Power: PowerUnknown}
	for _, f := range strings.Fields(v["ups.status"]) {
		switch f {
		case "OL":
			if r.Power == PowerUnknown {
				r.Power = PowerLine
			}
		case "OB":
			r.Power = PowerBattery
		case "LB":
			r.BatteryLow = true
		case "RB":
			r.BatteryReplace = true
		}
	}
	number := func(key string, top float64) *float64 {
		f, err := strconv.ParseFloat(v[key], 64)
		if err != nil || math.IsNaN(f) || f < 0 || f > top {
			return nil
		}
		return &f
	}
	r.Charge = number("battery.charge", 100)
	r.RuntimeSeconds = number("battery.runtime", 365*24*3600)
	r.Load = number("ups.load", 1000)
	return r
}
