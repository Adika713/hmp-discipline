# Troubleshooting Guide

## Common Issues

### Resource Won't Load

**Symptoms:**
- Resource not appearing in server console
- Errors in `logs/hogwarts-mp.log`

**Solutions:**
1. **Check build output:** Ensure `dist/` folder exists with compiled JavaScript
   ```bash
   cd resources/hmp-hogwarts-discipline
   npm run build
   ls dist/server/main.js  # Should exist
   ```

2. **Verify package.json:** Check `arcanemp` section has correct paths
   ```json
   "arcanemp": {
     "serverScripts": ["dist/server/main.js"],
     "clientScripts": ["dist/client/main.js"],
     "sharedScripts": ["dist/shared/constants.js", "dist/shared/types.js", "dist/shared/utils.js"],
     "files": ["ui/**/*", "config/default.json", "migrations/*.sql"]
   }
   ```

3. **Check ArcaneMP version:** Requires v1.18.0+
   - Look for `minApiVersion` in package.json
   - Update server if needed

4. **File permissions:** Ensure server can read resource files
   ```bash
   chmod -R 755 resources/hmp-hogwarts-discipline
   ```

### Database Errors

**Symptoms:**
- `SQLITE_CANTOPEN` or `SQLITE_READONLY`
- `UNIQUE constraint failed` on startup
- Corrupted database errors

**Solutions:**

1. **Write permissions:**
   ```bash
   # Server directory must be writable
   ls -la resources/hmp-hogwarts-discipline/
   # Should be owned by server user
   ```

2. **Disk space:**
   ```bash
   df -h .
   # Ensure adequate space
   ```

3. **Database integrity:**
   ```bash
   sqlite3 hmp-hogwarts-discipline.db "PRAGMA integrity_check"
   # Should return "ok"
   ```

4. **Reset database (loses all data):**
   ```bash
   rm hmp-hogwarts-discipline.db
   # Restart server - migrations will re-run
   ```

5. **WAL mode issues:** If on network filesystem, disable WAL:
   ```json
   {
     "database": {
       "enableWAL": false
     }
   }
   ```

### UI Not Opening

**Symptoms:**
- Pressing F6 does nothing
- UI opens but shows blank/white screen
- Console errors in CEF devtools

**Solutions:**

1. **Keybind conflict:** Check if F6 is bound elsewhere
   - Try `/discipline ui` command instead

2. **Build client scripts:**
   ```bash
   npm run build
   # Verify dist/client/main.js exists
   ```

3. **CEF devtools:** Press F12 in-game to open CEF console
   - Look for JavaScript errors
   - Check Network tab for failed resource loads

4. **UI files packaging:** Verify `files` in package.json includes `ui/**/*`
   - Rebuild after adding UI files

5. **CSP issues:** ArcaneMP CEF has Content Security Policy
   - All scripts/styles must be inline or in the HTML file
   - No external CDN resources allowed

### Permission Denied Errors

**Symptoms:**
- "Insufficient permissions" notifications
- Actions silently fail
- Audit log shows `unauthorized_access`

**Solutions:**

1. **Check character role:**
   ```bash
   # In server console or via admin UI
   # Navigate to Characters → Search character → View roles
   ```

2. **Verify permissions:**
   - Open UI as admin → Permissions tab
   - Check effective permissions for character
   - Direct grants override role permissions

3. **Common permission issues:**
   - Students need `discipline.case.create` to make cases
   - Prefects need `discipline.case.assign` to assign
   - Professors need `discipline.case.close` to close
   - Only admins can provision new admins

4. **Grant permission manually:**
   ```javascript
   // In server console or admin UI
   // Permissions tab → Grant Permission
   // Character: [target] | Permission: discipline.case.create
   ```

### Admin Provisioning Not Working

**Symptoms:**
- "Invalid or expired provisioning secret"
- "Provisioning secret already used"
- Nothing happens when using secret

**Solutions:**

1. **Secret expired:** Secrets default to 24 hours
   ```bash
   # Create new secret
   node dist/server/commands/provisionAdmin.js 24
   ```

2. **Already used:** Secrets are single-use
   ```bash
   # Check audit log for 'admin_provisioned' entries
   # Create new secret if needed
   ```

3. **Wrong secret:** Copy exactly including `HMP-DISC-` prefix
   - Case-sensitive
   - No extra spaces

4. **Character not found:** Must join server first
   - Character auto-registers on first join
   - Then use provisioning secret

### Case/Witness Not Appearing

**Symptoms:**
- Created case not in list
- Witness statement not showing
- UI shows outdated data

**Solutions:**

1. **Refresh UI:** Close and reopen (F6 twice)
2. **Check filters:** Dashboard has filters that may hide items
3. **Pagination:** Default shows 25 items per page
4. **Real-time updates:** Should auto-refresh, but reconnect if needed

### Performance Issues

**Symptoms:**
- Slow case loading
- UI lag
- High memory usage

**Solutions:**

1. **Database indexes:** Ensure migrations ran (check `schema_migrations` table)
2. **Vacuum database:**
   ```bash
   sqlite3 hmp-hogwarts-discipline.db "VACUUM; ANALYZE;"
   ```
3. **Audit log cleanup:** Old logs accumulate
   ```bash
   # Config: audit_retention_days (default 365)
   # Or manual cleanup:
   sqlite3 hmp-hogwarts-discipline.db "DELETE FROM audit_log WHERE created_at < $(date -d '1 year ago' +%s)000;"
   ```
4. **Pagination:** Don't load all cases at once - use paginated API

### Migration Failures

**Symptoms:**
- Server crashes on startup
- "Migration failed" errors
- Schema version mismatch

**Solutions:**

1. **Check migration status:**
   ```bash
   node dist/server/database/migrate.js --status
   ```

2. **Manual migration fix:**
   ```bash
   # If migration partially applied, may need manual SQL
   sqlite3 hmp-hogwarts-discipline.db ".schema"
   ```

3. **Force re-migrate (careful):**
   ```bash
   # Backup first!
   sqlite3 hmp-hogwarts-discipline.db "DELETE FROM schema_migrations;"
   # Restart server
   ```

## Debugging Tips

### Enable Debug Logging

```json
// config/local.json
{
  "logLevel": "debug"
}
```

### Server Console Commands

```bash
# Check resource status
resources

# View resource info
resource info hmp-hogwarts-discipline

# Restart resource
resource restart hmp-hogwarts-discipline
```

### Database Inspection

```bash
# List tables
sqlite3 hmp-hogwarts-discipline.db ".tables"

# Check case count
sqlite3 hmp-hogwarts-discipline.db "SELECT COUNT(*) FROM cases;"

# View recent cases
sqlite3 hmp-hogwarts-discipline.db "SELECT case_number, title, status FROM cases ORDER BY created_at DESC LIMIT 10;"

# Check audit log
sqlite3 hmp-hogwarts-discipline.db "SELECT action, actor_name, created_at FROM audit_log ORDER BY created_at DESC LIMIT 20;"
```

### Network Issues

If using external integrations (Discord webhooks):

1. **Test webhook:**
   ```bash
   curl -X POST "WEBHOOK_URL" -H "Content-Type: application/json" -d '{"content":"Test"}'
   ```

2. **Check firewall:** Ensure server can reach `discord.com` on port 443

3. **Proxy:** Configure if server behind proxy

## Getting Help

1. **Check logs first:** `logs/hogwarts-mp.log`
2. **Search existing issues:** GitHub Issues
3. **Discord support:** #hogwarts-mp on ArcaneMP Discord
4. **Create issue:** Include logs, steps to reproduce, server version

## Error Codes Reference

| Code | Meaning | Resolution |
|------|---------|------------|
| `SQLITE_CANTOPEN` | Can't open database | Check permissions/path |
| `SQLITE_READONLY` | Database read-only | Check file permissions |
| `UNIQUE constraint failed` | Duplicate key | Check unique constraints |
| `FOREIGN KEY constraint failed` | Invalid reference | Check related records exist |
| `Insufficient permissions` | Auth failure | Grant required permission |
| `Invalid provisioning secret` | Bad/expired secret | Generate new secret |
| `Character not found` | Missing character | Register character first |
| `Case not found` | Invalid case ID | Verify case exists |