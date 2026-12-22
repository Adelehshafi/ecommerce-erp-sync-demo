/** The time of the simulated shop. It can run faster, so nobody has to wait fifteen real minutes for a retry. */
export class Clock {
  speed = 1;
  private origin: number;
  private startedAt: number;

  constructor(private readonly real: () => number = Date.now) {
    this.startedAt = real();
    this.origin = this.startedAt;
  }

  now(): number {
    return this.origin + (this.real() - this.startedAt) * this.speed;
  }

  setSpeed(speed: number): void {
    this.origin = this.now();
    this.startedAt = this.real();
    this.speed = speed;
  }

  /** Jumps ahead. Only the tests use it. */
  travel(ms: number): void {
    this.origin += ms;
  }
}

export const MINUTE = 60_000;

const TEHRAN = 3.5 * 60 * MINUTE;

export const tehranIso = (time: number): string => `${new Date(time + TEHRAN).toISOString().slice(0, 19)}+03:30`;
export const utcIso = (time: number): string => `${new Date(time).toISOString().slice(0, 19)}.000000Z`;
