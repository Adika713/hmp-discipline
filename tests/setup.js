// Test setup file
const { join } = require('path');
const { existsSync, mkdirSync, rmSync } = require('fs');

// Global test utilities
global.TEST_DB_DIR = join(__dirname, '..', 'test-db');

beforeAll(() => {
  if (existsSync(global.TEST_DB_DIR)) {
    rmSync(global.TEST_DB_DIR, { recursive: true });
  }
  mkdirSync(global.TEST_DB_DIR, { recursive: true });
});

afterAll(() => {
  if (existsSync(global.TEST_DB_DIR)) {
    rmSync(global.TEST_DB_DIR, { recursive: true });
  }
});

// Mock ArcaneMP globals for testing
global.Events = {
  on: jest.fn(),
  emit: jest.fn(),
  off: jest.fn()
};

global.Player = jest.fn().mockImplementation(() => ({
  serverId: 'test-server-id',
  accountId: 'test-account-id',
  nickname: 'TestPlayer',
  id: 'test-player-id',
  sendChat: jest.fn(),
  setControlOwnership: jest.fn()
}));

global.Chat = {
  addCommand: jest.fn(),
  sendToAll: jest.fn()
};

global.World = {
  state: new Map(),
  stateId: 'world-state'
};

global.WorldObjectManager = {};
global.PlayerManager = {};
global.CharacterManager = {};
global.InventoryCatalog = {};
global.NPCManager = {};
global.BeastManager = {};
global.Spells = {};
global.Doors = {};
global.Gates = {};
global.Herbology = {};
global.Brewing = {};
global.Camps = {};
global.Sanctuary = {};
global.Lootables = {};
global.LootSpots = {};
global.FxManager = {};
global.LightManager = {};
global.LevelObjects = {};
global.Arenas = {};
global.Audio = {};
global.Voice = {};
global.Pvp = {};
global.HousePoints = {};
global.Messages = {};
global.ExecutionEnvironment = 'server';

global.console = {
  ...console,
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};

// Polyfill for structuredClone if not available
if (typeof structuredClone === 'undefined') {
  global.structuredClone = (obj) => JSON.parse(JSON.stringify(obj));
}