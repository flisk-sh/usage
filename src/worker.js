import { WorkerEntrypoint } from 'cloudflare:workers';
import { handle, report } from './app.js';

export { Deletions } from './deletions-object.js';
export { Person } from './person-object.js';

export default { fetch: (request, env) => handle(request, env) };

// What another Flisk Worker is bound to (entrypoint = "Intake", props = { app = "chat" }). It can only add; reading needs a signed call.
export class Intake extends WorkerEntrypoint {
  report(reports) {
    return report(this.env, this.ctx.props, reports);
  }
}
