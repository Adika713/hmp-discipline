// ArcaneMP Server API Type Declarations
// These types are provided by the ArcaneMP runtime

declare namespace ArcaneMP {
  interface ServerPlayer {
    id: string;
    serverId: string;
    accountId: string;
    nickname: string;
    name: string;
    position: Vector3;
    rotation: Quaternion;
    dimension: number;
    health: number;
    maxHealth: number;
    armor: number;
    isDead: boolean;
    vehicle: ServerVehicle | null;
    seat: number;
    ping: number;
    ip: string;
    hardwareId: string;
    state: StateBag;
    inventory: PlayerInventory;
    sendChat(message: string): void;
    emit(event: string, ...args: any[]): void;
    sendNotification(title: string, message: string, duration?: number): void;
    setControlOwnership(owned: boolean): void;
    kick(reason?: string): void;
    ban(reason?: string, duration?: number): void;
    freeze(frozen: boolean): void;
    teleport(position: Vector3, rotation?: Quaternion): void;
    giveWeapon(weapon: string, ammo?: number): void;
    removeWeapon(weapon: string): void;
    setModel(model: string): void;
    setClothes(clothes: ClothesData): void;
    playAnimation(dict: string, name: string, flags?: number): void;
    stopAnimation(): void;
    setHealth(health: number): void;
    setArmor(armor: number): void;
  }

  interface ServerVehicle {
    id: number;
    model: string;
    position: Vector3;
    rotation: Quaternion;
    primaryColor: number;
    secondaryColor: number;
    driver: ServerPlayer | null;
    passengers: ServerPlayer[];
    engine: boolean;
    locked: boolean;
    destroyed: boolean;
  }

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
    set(key: string, value: any, options?: { scope?: 'broadcast' | 'owner' | 'server' }): boolean;
    has(key: string): boolean;
    remove(key: string): void;
    keys(): string[];
    toObject(): Record<string, any>;
    onChange(key: string, handler: (value: any) => void): () => void;
  }

  interface PlayerInventory {
    list(): InventoryItem[];
    add(item: InventoryItem, options?: InventoryOptions): boolean;
    remove(itemId: string, amount?: number): boolean;
    replace(items: InventoryItem[]): void;
  }

  interface InventoryItem {
    id: string;
    name: string;
    amount: number;
    metadata?: Record<string, any>;
  }

  interface InventoryOptions {
    slot?: number;
    notify?: boolean;
  }

  interface ClothesData {
    [key: string]: any;
  }

  // Events
  const Events: {
    on(event: string, handler: (...args: any[]) => void): void;
    onClient(event: string, handler: (...args: any[]) => void): void;
    off(event: string, handler: (...args: any[]) => void): void;
    emit(event: string, ...args: any[]): void;
    once(event: string, handler: (...args: any[]) => void): void;
  };

  // Chat
  const Chat: {
    sendToAll(message: string): void;
    sendToPlayer(player: ServerPlayer, message: string): void;
    addCommand(name: string, handler: (player: ServerPlayer, args: string[]) => void): void;
    removeCommand(name: string): void;
  };

  // Player Manager
  const PlayerManager: {
    getAll(): ServerPlayer[];
    getById(id: string): ServerPlayer | null;
    getByServerId(serverId: string): ServerPlayer | null;
    getByAccountId(accountId: string): ServerPlayer | null;
    onPlayerConnect(handler: (player: ServerPlayer) => void): void;
    onPlayerDisconnect(handler: (player: ServerPlayer, reason: string) => void): void;
  };

  // World
  const World: {
    state: StateBag | null;
    stateId: string;
    getAllPlayers(): ServerPlayer[];
    getAllVehicles(): ServerVehicle[];
  };

  // Console
  const console: {
    log(...args: any[]): void;
    warn(...args: any[]): void;
    error(...args: any[]): void;
    debug(...args: any[]): void;
  };

  // Timers
  function setTimeout(handler: () => void, timeout: number): NodeJS.Timeout;
  function clearTimeout(timeout: NodeJS.Timeout): void;
  function setInterval(handler: () => void, timeout: number): NodeJS.Timeout;
  function clearInterval(interval: NodeJS.Timeout): void;
}

declare const Events: ArcaneMP.Events;
declare const Chat: ArcaneMP.Chat;
declare const PlayerManager: ArcaneMP.PlayerManager;
declare const World: ArcaneMP.World;
declare const console: ArcaneMP.console;
declare function setTimeout(handler: () => void, timeout: number): NodeJS.Timeout;
declare function clearTimeout(timeout: NodeJS.Timeout): void;
declare function setInterval(handler: () => void, timeout: number): NodeJS.Timeout;
declare function clearInterval(interval: NodeJS.Timeout): void;

export = ArcaneMP;
export as namespace ArcaneMP;
