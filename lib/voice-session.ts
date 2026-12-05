export type VoiceSessionEndReason = 'user' | 'remote' | 'error';

/** Guards the browser-side Vapi/Daily lifecycle against duplicate starts and teardown. */
export class VoiceSessionLifecycle {
  private starting = false;
  private finished = true;

  begin(): boolean {
    if (this.starting || !this.finished) return false;
    this.starting = true;
    this.finished = false;
    return true;
  }

  connected() {
    this.starting = false;
  }

  finish(reason: VoiceSessionEndReason): { stopCall: boolean } | null {
    if (this.finished) return null;
    this.starting = false;
    this.finished = true;
    return { stopCall: reason !== 'remote' };
  }

  failStart() {
    this.starting = false;
    this.finished = true;
  }

  cancel() {
    this.starting = false;
    this.finished = true;
  }
}
