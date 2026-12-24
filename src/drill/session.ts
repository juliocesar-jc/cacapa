/** Uma mesa de desafio com a mesma cara de uma sala, para a mesa 3D e os controles não notarem diferença. */
import { signal } from '@preact/signals';
import type { ShotInput } from '../rules';
import { profile, settings } from '../room/profile';
import type { Session } from '../room/session';
import { newRoom, type RoomState } from '../room/state';
import { bestOf, saveBest } from './progress';
import { openTable, stars, stepDrill, type Table } from './drill';

const ME = 'eu';

export class DrillSession {
  readonly state = signal<RoomState | null>(null);
  readonly table = signal<Table>(null as unknown as Table);
  readonly shots = signal(0);
  readonly foul = signal(false);
  /** Estrelas desta tentativa, quando a mesa fica limpa. */
  readonly won = signal<{ stars: number; record: boolean } | null>(null);
  /** Já viu a solução nesta tentativa: vale no máximo uma estrela. */
  readonly peeked = signal(false);
  readonly id = ME;
  readonly online = signal(false);
  readonly photos = signal<Record<string, string>>({});
  readonly links = signal({});
  readonly isHost = true;
  readonly shotPending = false;
  aim = null;
  onError: (t: string) => void = () => {};
  private seq = 0;

  constructor(t: Table) { this.load(t); }
  now() { return Date.now(); }
  sendAim() { /* ninguém assistindo */ }
  dispatch() { return null; }
  option() { /* sem decisões aqui */ }
  updateProfile() { /* a mesa é só minha */ }

  load(t: Table) {
    const s = newRoom('DESAFIO', ME, 0), { nick, hue, cue } = profile.value, { cloth, hall } = settings.value;
    const none = { shots: 0, potted: 0, fouls: 0, run: 0, best: 0, time: 0 };
    s.config = { ...s.config, mode: 'bola8', call: 'livre', clock: 0, guide: 'parcial', cloth, hall };
    s.members = [{ id: ME, nick: nick || 'Você', hue, cue, joined: 0, online: true, lostAt: null }];
    s.seats = [ME, null];
    s.phase = 'playing';
    s.match = {
      id: `desafio-${t.id}-${++this.seq}`, players: [ME, 'mesa'], wins: [0, 0], frame: 1, game: openTable(t), shotNo: 0, lastShot: null, deadline: null, pausedAt: null,
      stalemate: [false, false], extension: [false, false], stats: [{ ...none }, { ...none }], turnAt: 0,
    };
    this.table.value = t;
    this.shots.value = 0;
    this.foul.value = false;
    this.won.value = null;
    this.peeked.value = false;
    this.state.value = s;
  }

  shoot(input: ShotInput): string | null {
    const s = this.state.value!, m = s.match!, r = stepDrill(m.game, input);
    if (typeof r === 'string') { this.onError(r); return r; }
    const no = m.shotNo + 1;
    this.shots.value++;
    this.foul.value = r.foul;
    this.state.value = { ...s, rev: s.rev + 1, match: { ...m, game: r.next, shotNo: no, lastShot: { no, by: 0, before: r.out.before, input, at: this.now(), dur: r.out.sim.duration * 1000 } } };
    if (r.done) {
      const t = this.table.value, n = this.peeked.value ? 1 : stars(this.shots.value, t.par), old = bestOf(t.id);
      this.won.value = { stars: n, record: n > old };
      saveBest(t.id, n);
    }
    return null;
  }

  /** A mesa e os controles só usam o que esta classe tem. */
  asSession() { return this as unknown as Session; }
}
