// Invented plans for the development mock server; no Docker calls or real execution.
import type { PlanStep, ServiceArtifact, ServiceInput, ServicePlan, ServiceUpdateInput } from './api';
export function mockServicePlan(kind: 'create' | 'delete', input: ServiceInput, removeVolumes = false): ServicePlan {
 const spec = input.spec;
 const storage = ['sftp', 'ftp', 's3', 'nfs'].includes(input.type);
 const blockers: string[] = [];
 const warnings: string[] = [];
 if (kind === 'create') {
  if (input.type === 'nfs') blockers.push('Mock: kernel nfsd and CAP_SYS_ADMIN are unavailable through the Swarm agent contract.');
  if (storage) {
   if (spec.requireDigest && !String(spec.image).includes('@sha256:')) blockers.push('Mock: requireDigest needs an image digest.');
   else if (!String(spec.image).includes('@sha256:')) warnings.push('Mock: image is pinned by tag only.');
   warnings.push('Mock: local service data has no backup.');
   if (input.type === 'sftp' && !spec.hostKeySecret) warnings.push('Mock: without a host key secret the SSH identity may change on restart.');
   if (input.type === 'ftp' && spec.mode === 'ftp') warnings.push('Mock: FTP sends credentials without encryption.');
   if (input.type === 's3') warnings.push('Mock: single drive, no replication or erasure coding; published endpoints have no TLS.');
   if (input.type === 's3' && spec.consolePublishedPort) warnings.push('Mock: console is exposed directly.');
   if (input.type === 'nfs' && JSON.stringify(spec.exports).includes('no_root_squash')) warnings.push('Mock: no_root_squash grants remote root privileges.');
  }
 } else if (removeVolumes) warnings.push('Mock: data volumes will be deleted irreversibly.');
 const configArtifacts: ServiceArtifact[] = [];
 if (input.type === 'sftp' && !spec.usersConfig) configArtifacts.push({ name: 'sftp-users.json', mediaType: 'application/json', content: JSON.stringify(spec.users ?? [], null, 2) });
 if (input.type === 'ftp') configArtifacts.push({ name: 'ftp-users.json', mediaType: 'application/json', content: JSON.stringify(spec.users ?? [], null, 2) });
 if (input.type === 'traefik' && Array.isArray(spec.routers) && spec.routers.length) configArtifacts.push({ name: 'traefik-dynamic.yml', mediaType: 'application/yaml', content: '# Mock illustrative dynamic configuration\n' + JSON.stringify({ routers: spec.routers }, null, 2) });
 const configs: PlanStep[] = configArtifacts.map(a => ({ id: (kind === 'delete' ? 'remove-config-' : 'create-config-') + a.name, kind: kind === 'delete' ? 'remove-config' : 'create-config', config: 'mock-' + input.name + '-' + a.name + '-config', artifact: a.name, ...(kind === 'delete' ? { after: ['remove-service'] } : {}) }));
 const steps: PlanStep[] = kind === 'delete' ? [{ id: 'remove-service', kind: 'remove-service' }, ...configs, ...(removeVolumes ? [{ id: 'remove-volumes', kind: 'remove-volume' }] : [])] : [
  ...(storage ? [{ id: 'create-volume', kind: 'create-volume', note: 'Mock: identity-guarded local volume' }] : []),
  ...configs,
  { id: 'create-service', after: configs.map(c => c.id), kind: input.type === 'galera' ? 'create-cluster' : 'create-service', note: 'Mock: ' + input.name, conditions: ['owned resources only'] }
 ];
 const executable = blockers.length === 0;
 return {
  kind, name: input.name, type: input.type, steps, warnings, blockers, executable,
  requiresApproval: !(kind === 'create' && input.type === 'galera'),
  artifacts: kind === 'delete' ? [] : [{ name: 'mock-desired-spec.json', mediaType: 'application/json', content: JSON.stringify(spec, null, 2) }, ...configArtifacts],
  agentSteps: executable ? steps.map(s => ({ id: s.id, command: s.kind, target: String((spec.placement as { hostId?: string })?.hostId ?? 'mock-host-1'), args: s.config ? { mock: true, name: s.config, artifact: s.artifact } : { mock: true, spec }, preconditions: ['mock ownership gate'] })) : [],
  provisionalIds: true,
  text: kind === 'delete' ? 'Mock removal plan; data is kept unless explicitly selected.' : 'Mock creation plan — illustrative steps only; the real manager supplies the exact operation.'
 };
}
export function mockUpdatePlan(input: ServiceInput, body: ServiceUpdateInput, previous?: Record<string, unknown>): ServicePlan {
 const target = body.rollback ? previous : body.spec;
 const plan = mockServicePlan('create', { ...input, spec: target ?? input.spec });
 plan.kind = 'update'; plan.requiresApproval = true;
 if (!['container', 'traefik'].includes(input.type)) plan.blockers.push('Mock: this type has no generic update executor.');
 if (body.rollback && !previous) plan.blockers.push('Mock: no previous spec is available.');
 if (body.strategy.order === 'start-first' && Array.isArray(input.spec.volumes) && input.spec.volumes.length) plan.blockers.push('Mock: start-first cannot share a local volume.');
 for (const key of ['replicas', 'placement', 'volumes']) if (target && JSON.stringify(target[key]) !== JSON.stringify(input.spec[key])) plan.blockers.push('Mock: immutable field ' + key);
 const gates: Record<string, string> = { 'check-health': 'all desired tasks running', 'hold-healthy': `service and canary running for ${body.strategy.canary?.holdSeconds ?? 0}s` };
 const canary = body.strategy.canary ? ['create-service', 'hold-healthy', 'remove-cluster-service'] : [];
 const toSteps = (kinds: string[]) => kinds.map((kind, i) => ({ id: `${String(i + 1).padStart(2, '0')}-${kind}`, kind, conditions: gates[kind] ? [gates[kind]] : [] }));
 plan.steps = toSteps([...canary, 'update-service', 'await-service', 'check-health']);
 plan.executable = plan.blockers.length === 0;
 const agent = (steps: ServicePlan['steps'], spec: unknown) => steps.map(s => ({ id: s.id, command: gates[s.kind] ? undefined : s.kind, target: 'mock-host-1', args: { mock: true, spec, strategy: body.strategy }, preconditions: s.conditions ?? [] }));
 plan.agentSteps = plan.executable ? agent(plan.steps, target) : [];
 plan.text = body.strategy.canary ? 'Mock canary update: the canary runs and is held healthy before the rolling update; review the prepared rollback plan and approve separately.' : 'Mock rolling update; review the prepared rollback plan and approve separately.';
 const rbSteps = toSteps([...(body.strategy.canary ? ['remove-cluster-service'] : []), 'update-service', 'await-service', 'check-health']);
 plan.rollback = { ...plan, rollback: undefined, steps: rbSteps, text: 'Mock prepared rollback: separate request and approval required.', artifacts: [], agentSteps: plan.executable ? agent(rbSteps, input.spec) : [] };
 return plan;
}
