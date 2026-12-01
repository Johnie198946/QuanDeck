import { desktopHost } from '../../src/integration/desktop';

/** One request owns one native invocation. An IPC rejection alone is not a stop receipt. */
export class ProjectAssistantRequest {
  readonly id = crypto.randomUUID();
  private controller = new AbortController();
  private native = false;
  private stopping?: Promise<boolean>;

  get signal() { return this.controller.signal; }
  get stopPending() { return !!this.stopping; }

  async invoke<T>(send: (requestId:string) => Promise<T>): Promise<T> {
    this.signal.throwIfAborted();
    this.native = true;
    try {
      const result = await send(this.id);
      // A final result may race the cancellation receipt on a separate IPC channel.
      // A rejected cancellation leaves a successfully completed answer available.
      if (this.stopping) await this.stopping.catch(() => false);
      this.signal.throwIfAborted();
      return result;
    } catch (error) {
      if (this.stopping) await this.stopping;
      throw error;
    } finally { this.native = false; }
  }

  stop(): Promise<boolean> {
    if (this.stopping) return this.stopping;
    if (!this.native) {
      this.controller.abort();
      return Promise.resolve(true);
    }
    const stop = desktopHost()?.stopAssistant;
    if (!stop) return Promise.reject(Error('当前桌面无法确认 Agent 已停止。'));
    this.stopping = stop(this.id).then(receipt => {
      if (receipt.requestId !== this.id) throw Error('停止回执与本次请求不一致。');
      if (receipt.stopped) this.controller.abort();
      return receipt.stopped;
    }).finally(() => { this.stopping = undefined; });
    return this.stopping;
  }
}
