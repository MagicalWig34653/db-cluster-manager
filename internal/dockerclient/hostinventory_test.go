// SPDX-License-Identifier: AGPL-3.0-only

package dockerclient

import (
	"context"
	"reflect"
	"testing"

	"github.com/MagicalWig34653/db-cluster-manager/internal/agent"
)

func TestHostContainers(t *testing.T) {
	f := newFakeDaemon(t)
	f.route("GET /v1.47/containers/json", reply{status: 200, body: `[
	 {"Id":"a","Names":["/shop_web.1.abc"],"Image":"nginx:1.29@sha256:0123","State":"running","Status":"Up 2 hours (unhealthy)",
	  "Labels":{"com.docker.swarm.service.name":"shop_web","com.docker.stack.namespace":"shop","secret.label":"x"},
	  "Ports":[{"PrivatePort":80,"PublicPort":8080,"Type":"tcp","IP":"0.0.0.0"},{"PrivatePort":80,"PublicPort":8080,"Type":"tcp","IP":"::"},
	           {"PrivatePort":9000,"Type":"tcp"},{"PrivatePort":81,"PublicPort":8081,"Type":"tcp","IP":"127.0.0.1"}],
	  "NetworkSettings":{"Networks":{"shop_net":{},"bridge":{},"ingress":{},"docker_gwbridge":{}}}},
	 {"Id":"b","Names":["/old"],"Image":"sha256:deadbeef","State":"exited","Status":"Exited (1) 3 hours ago","Labels":{}},
	 {"Id":"c","Names":["/shop_web.1.old"],"Image":"nginx:1.29","State":"exited","Status":"Exited (0) 1 day ago",
	  "Labels":{"com.docker.swarm.service.name":"shop_web"}},
	 {"Id":"d","Names":["/shop_web.1.stuck"],"Image":"nginx:1.29","State":"dead","Status":"Dead",
	  "Labels":{"com.docker.swarm.service.name":"shop_web"}}]`})
	c := f.client(Options{})
	got, err := c.HostContainers(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	want := []agent.HostContainer{
		{Name: "old", Image: "", State: "exited"},
		{Name: "shop_web.1.abc", Service: "shop_web", Stack: "shop", Image: "nginx:1.29", State: "running", Health: "unhealthy",
			Ports: []agent.HostPort{{Published: 8080, Protocol: "tcp"}}, Networks: []string{"shop_net"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
}

func TestPublishedServicePorts(t *testing.T) {
	f := newFakeDaemon(t)
	f.route("GET /v1.47/services", reply{status: 200, body: `[
	 {"ID":"s1","Spec":{"Name":"shop_web"},"Endpoint":{"Ports":[
	   {"Protocol":"tcp","TargetPort":80,"PublishedPort":8080,"PublishMode":"ingress"},
	   {"Protocol":"tcp","TargetPort":81,"PublishedPort":8081,"PublishMode":"host"}]}},
	 {"ID":"s2","Spec":{"Name":"db"},"Endpoint":{}}]`})
	got, err := f.client(Options{}).PublishedServicePorts(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	// Host mode ports are already part of the container list of their node.
	if want := []agent.HostServicePort{{Service: "shop_web", Published: 8080, Protocol: "tcp"}}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v", got)
	}
}
