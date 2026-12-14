// ArcaneMP Client API Type Declarations (ArcaneMP 1.18.0)
// Based on actual runtime APIs used by academy-admin, academy-ui, etc.

interface Vector3 {
  x: number;
  y: number;
  z: number;
}

interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

interface StateBag {
  get(key: string): any;
  has(key: string): boolean;
  keys(): string[];
  toObject(): Record<string, any>;
  onChange(key: string, handler: (value: any) => void): () => void;
}

interface LocalPlayerStateInfo {
  getHealth(): number | null;
  getMaxHealth(): number | null;
}

interface LocalPlayer {
  getPosition(): Vector3 | null;
  setPosition(x: number, y: number, z: number): void;
  setCollision(enabled: boolean): void;
  suspendGravity(): void;
  restoreGravity(): void;
  resetFall(): void;
  stateInfo: LocalPlayerStateInfo;
  getRotation(): Vector3 | null;
  setRotation(yaw: number, options?: { camera?: boolean }): void;
}

interface CameraCapture {
  rotation?: {
    yaw: number;
    pitch: number;
    roll: number;
  };
}

interface Camera {
  capture(): CameraCapture | null;
}

interface World {
  lineTrace(start: Vector3, end: Vector3, options: { channel: string }): { location?: Vector3 } | null;
}

interface Game {
  setActionScreenEnabled(enabled: boolean): void;
  setToolWheelEnabled(enabled: boolean): void;
  setMenuPageEnabled(page: string, enabled: boolean): void;
}

interface Hud {
  groups(): string[];
  hideGroup(group: string): void;
}

interface MapCapture {
  capture(options: { name: string; x: number; y: number; yaw: number; size: number; extent: number; fog: boolean }): void;
  lastImage(): string | null;
  busy(): boolean;
}

interface Spells {
  currentLoadout(): number | null;
  loadout(set: number): { slots: string[] } | null;
  cooldowns(): Array<{ spell: string; total: number; remaining: number }> | null;
}

declare const LocalPlayer: LocalPlayer;
declare const Camera: Camera;
declare const World: World;
declare const Game: Game;
declare const Hud: Hud;
declare const MapCapture: MapCapture;
declare const Spells: Spells;

declare const Web: {
  createView(url: string, options: { width: number; height: number; x: number; y: number; zIndex: number; visible: boolean; focus: boolean }): any;
  emit(view: any, eventName: string, data: any): void;
  on(view: any, eventName: string, handler: (data: any) => void): void;
  focusView(view: any, focus: boolean): void;
  hideView(view: any): void;
  showView(view: any): void;
  destroyView(view: any): void;
};

declare const Key: {
  bind(key: string, handler: () => void): void;
  isDown(...keys: string[]): boolean;
};

declare const Events: {
  on(event: string, handler: (...args: any[]) => void): void;
  off(event: string, handler: (...args: any[]) => void): void;
  emit(event: string, ...args: any[]): void;
  once(event: string, handler: (...args: any[]) => void): void;
  emitServer(event: string, ...args: any[]): void;
};

declare const console: {
  log(...args: any[]): void;
  warn(...args: any[]): void;
  error(...args: any[]): void;
  debug(...args: any[]): void;
};