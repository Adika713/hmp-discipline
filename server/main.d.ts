declare global {
    interface Player {
        disciplineCharacterId?: string;
        disciplineAccountId?: string;
        disciplinePermissions?: string[];
        disciplineRoles?: string[];
        disciplineIsAdmin?: boolean;
        serverId: string;
        id: string;
        accountId: string;
        nickname: string;
        sendChat(message: string): void;
    }
}
export {};
//# sourceMappingURL=main.d.ts.map