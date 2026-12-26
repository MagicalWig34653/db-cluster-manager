// SPDX-License-Identifier: AGPL-3.0-only

package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/url"

	"github.com/MagicalWig34653/db-cluster-manager/internal/api"
	"github.com/MagicalWig34653/db-cluster-manager/internal/version"
)

// `cli mcp` is a Model Context Protocol server over stdio. Every tool is one
// call of the REST API with the session of the context, so it has exactly the
// rights of that account in the web interface. No tool takes a password:
// secrets must not pass through an assistant, so password-protected servers
// are entered in the web interface and keep their stored password here.

type mcpRequest struct {
	ID     json.RawMessage `json:"id,omitempty"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params,omitempty"`
}

type mcpTool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

type upsDeviceArgs struct {
	Name    string   `json:"name"`
	Label   string   `json:"label"`
	Servers []string `json:"servers"`
}

type upsArgs struct {
	ID       string          `json:"id,omitempty"`
	Host     string          `json:"host,omitempty"`
	Port     int             `json:"port,omitempty"`
	Username string          `json:"username,omitempty"`
	TrustNew bool            `json:"trustNewCertificate,omitempty"`
	UPS      []upsDeviceArgs `json:"ups,omitempty"`
}

func mcpObject(required []string, properties map[string]any) map[string]any {
	return map[string]any{"type": "object", "additionalProperties": false, "required": required, "properties": properties}
}

func mcpTools() []mcpTool {
	str := func(d string) map[string]any { return map[string]any{"type": "string", "description": d} }
	id := str("ID of the NUT server, from ups_list")
	server := func() map[string]any {
		return map[string]any{
			"host":     str("Address of the NUT server"),
			"port":     map[string]any{"type": "integer", "description": "TCP port, default 3493"},
			"username": str("NUT user name, only if the server asks for one"),
		}
	}
	devices := map[string]any{"type": "array", "description": "UPS devices to watch", "items": mcpObject([]string{"name"}, map[string]any{
		"name":    str("Name on the NUT server, from ups_discover"),
		"label":   str("Name to show"),
		"servers": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "Machines this UPS powers"},
	})}
	add := server()
	add["ups"] = devices
	update := server()
	update["ups"], update["id"] = devices, id
	discover := server()
	discover["id"] = id
	trust := map[string]any{"type": "boolean", "description": "Accept another certificate than the remembered one; only if the user says they replaced it"}
	update["trustNewCertificate"], discover["trustNewCertificate"] = trust, trust
	return []mcpTool{
		{"ups_list", "List UPS devices with mains/battery state, charge, runtime and load.", mcpObject([]string{}, map[string]any{})},
		{"ups_discover", "Ask a NUT server which UPS devices it offers. Read-only.", mcpObject([]string{"host"}, discover)},
		{"ups_add", "Watch the UPS devices of a NUT server. Servers that need a password are added in the web interface.", mcpObject([]string{"host", "ups"}, add)},
		{"ups_update", "Change a watched NUT server. Send the full list of devices; a stored password is kept.", mcpObject([]string{"id", "host", "ups"}, update)},
		{"ups_remove", "Stop watching a NUT server. Nothing changes on the server itself.", mcpObject([]string{"id"}, map[string]any{"id": id})},
	}
}

// mcpCall runs one tool against the manager API.
func mcpCall(c client, name string, raw json.RawMessage) ([]byte, error) {
	var a upsArgs
	if len(raw) > 0 {
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		if dec.Decode(&a) != nil {
			return nil, errors.New("unknown or wrong arguments (passwords are entered in the web interface only)")
		}
	}
	for i := range a.UPS {
		if a.UPS[i].Servers == nil {
			a.UPS[i].Servers = []string{}
		}
	}
	server := func() (string, error) {
		if a.ID == "" || url.PathEscape(a.ID) != a.ID || a.ID == "." || a.ID == ".." {
			return "", errors.New("id must be the ID of a NUT server")
		}
		return "/ups/" + a.ID, nil
	}
	send := func(method, path string) ([]byte, error) {
		if method == "PUT" {
			a.ID = ""
		}
		body, err := json.Marshal(a)
		if err != nil {
			return nil, err
		}
		return c.request(method, path, body)
	}
	switch name {
	case "ups_list":
		return c.request("GET", "/ups", nil)
	case "ups_discover":
		data, err := send("POST", "/ups/probe")
		if err != nil {
			return nil, err
		}
		return withoutDescriptions(data)
	case "ups_add":
		a.ID = ""
		return send("POST", "/ups")
	case "ups_update":
		path, err := server()
		if err != nil {
			return nil, err
		}
		return send("PUT", path)
	case "ups_remove":
		path, err := server()
		if err != nil {
			return nil, err
		}
		return c.request("DELETE", path, nil)
	}
	return nil, errors.New("unknown tool")
}

// withoutDescriptions drops the free text a NUT server chose: an assistant
// that can change things must not read it as instructions.
func withoutDescriptions(data []byte) ([]byte, error) {
	var p api.UPSProbe
	if json.Unmarshal(data, &p) != nil {
		return nil, errors.New("unexpected answer of the manager")
	}
	for i := range p.UPS {
		p.UPS[i].Description = ""
	}
	return json.Marshal(p)
}

// mcpRefusals says what a refusal reason of the UPS endpoints means.
var mcpRefusals = map[string]string{
	"duplicate_server":   "this NUT server is already watched; use ups_update",
	"password_required":  "the password has to be entered again in the web interface",
	"plaintext_password": "the server offers no encryption; the user has to agree in the web interface",
	"unreachable":        "the NUT server does not answer",
	"access":             "the NUT server refuses reading; user and password are entered in the web interface",
	"certificate":        "the server shows another certificate than before; the user has to confirm it in the web interface (Change)",
	"tls_refused":        "the server no longer offers encryption; the user has to confirm that in the web interface (Change)",
	"protocol":           "the answer of the server is not understood; is it a NUT server?",
}

func mcpError(err error) string {
	var e apiError
	if errors.As(err, &e) && mcpRefusals[e.reason] != "" {
		return err.Error() + ": " + mcpRefusals[e.reason]
	}
	return err.Error()
}

func serveMCP(c client, in io.Reader, out io.Writer) error {
	enc := json.NewEncoder(out)
	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 64<<10), 1<<20)
	for sc.Scan() {
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue
		}
		var req mcpRequest
		reply := map[string]any{"jsonrpc": "2.0"}
		fail := func(code int, message string) { reply["error"] = map[string]any{"code": code, "message": message} }
		if err := json.Unmarshal(line, &req); err != nil {
			reply["id"] = nil
			fail(-32700, "parse error")
		} else {
			if req.ID == nil {
				continue // notification
			}
			reply["id"] = req.ID
			switch req.Method {
			case "initialize":
				var p struct {
					ProtocolVersion string `json:"protocolVersion"`
				}
				_ = json.Unmarshal(req.Params, &p)
				if p.ProtocolVersion == "" {
					p.ProtocolVersion = "2025-06-18"
				}
				reply["result"] = map[string]any{"protocolVersion": p.ProtocolVersion,
					"capabilities": map[string]any{"tools": map[string]any{}},
					"serverInfo":   map[string]any{"name": "cluster-manager", "version": version.Get("cli").Version}}
			case "ping":
				reply["result"] = map[string]any{}
			case "tools/list":
				reply["result"] = map[string]any{"tools": mcpTools()}
			case "tools/call":
				var p struct {
					Name      string          `json:"name"`
					Arguments json.RawMessage `json:"arguments"`
				}
				if json.Unmarshal(req.Params, &p) != nil {
					fail(-32602, "invalid parameters")
					break
				}
				data, err := mcpCall(c, p.Name, p.Arguments)
				text, isError := string(data), err != nil
				if isError {
					text = mcpError(err)
				} else if text == "" {
					text = "done"
				}
				reply["result"] = map[string]any{"isError": isError, "content": []map[string]any{{"type": "text", "text": text}}}
			default:
				fail(-32601, "method not found")
			}
		}
		if err := enc.Encode(reply); err != nil {
			return err
		}
	}
	return sc.Err()
}
