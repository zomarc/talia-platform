import React, { useEffect, useMemo, useState } from 'react';
import {
  loadRoleCriteria,
  loadRoleComponentOps,
  loadRoleAppearanceThemes,
  saveRoleCriteria,
  saveRoleComponentOps,
  saveRoleAppearanceThemes,
} from '../../../services/data/roleCriteriaService';
import { DEFAULT_COMPONENT_OPTIONS } from '../../../lib/componentOptionsCatalog';
import { trackedFetchGraphql } from '../../../services/data/trackedGraphql';
import { TALIA_UI_THEME_REGISTRY_QUERY } from '../../../graphql/taliaUiThemeRegistryOperations';
import {
  TALIA_UI_THEME_KEYS,
  TALIA_UI_THEMES,
  mergeTaliaUiThemesFromDb,
} from '../../../themes/taliaUiThemes';

const ROLES = ['GUEST', 'USER', 'MANAGER', 'ADMIN', 'SUPER_USER'];

const orderedPaletteKeys = (dbThemes) => {
  const merged = mergeTaliaUiThemesFromDb(TALIA_UI_THEMES, dbThemes);
  const ordered = [...TALIA_UI_THEME_KEYS];
  for (const k of Object.keys(merged)) {
    if (!ordered.includes(k)) ordered.push(k);
  }
  return ordered.map((key) => ({
    key,
    label: merged[key]?.label || key,
    builtin: TALIA_UI_THEME_KEYS.includes(key),
  }));
};

const AdminRoleCriteriaPanel = () => {
  const [role, setRole] = useState('USER');
  const [criteriaText, setCriteriaText] = useState('{\n  "rangeKey": "all_future"\n}');
  const [opsText, setOpsText] = useState('{}');
  const [paletteCatalog, setPaletteCatalog] = useState(() => orderedPaletteKeys({}));
  const [allowedThemeKeys, setAllowedThemeKeys] = useState([...TALIA_UI_THEME_KEYS]);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);

  const builtinDefaultKeys = useMemo(() => [...TALIA_UI_THEME_KEYS], []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const registryData = await trackedFetchGraphql({
          query: TALIA_UI_THEME_REGISTRY_QUERY,
          component: 'AdminRoleCriteria',
          purpose: 'Load palette catalogue for role theme allow-list',
          tableName: 'config_setting',
        });
        if (cancelled) return;
        const themes = registryData?.taliaUiThemeRegistry?.themes;
        setPaletteCatalog(orderedPaletteKeys(themes && typeof themes === 'object' ? themes : {}));
      } catch {
        if (!cancelled) setPaletteCatalog(orderedPaletteKeys({}));
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setStatus('Loading…');
      try {
        const [criteria, ops, themes] = await Promise.all([
          loadRoleCriteria(role, { component: 'AdminRoleCriteria' }),
          loadRoleComponentOps(role, { component: 'AdminRoleCriteria' }),
          loadRoleAppearanceThemes(role, { component: 'AdminRoleCriteria' }),
        ]);
        if (cancelled) return;
        const { role: _r, updatedAt: _u, ...criteriaBody } = criteria || {};
        const { role: _or, updatedAt: _ou, ...opsBody } = ops || {};
        setCriteriaText(JSON.stringify(criteriaBody, null, 2));
        setOpsText(JSON.stringify(Object.keys(opsBody).length ? opsBody : {
          'cabin-deck-inventory': { allocate: role !== 'GUEST' && role !== 'USER' },
        }, null, 2));
        const savedKeys = Array.isArray(themes?.allowedThemeKeys) ? themes.allowedThemeKeys : [];
        setAllowedThemeKeys(savedKeys.length ? savedKeys : [...builtinDefaultKeys]);
        setStatus('');
      } catch (error) {
        if (!cancelled) setStatus(error?.message || 'Failed to load');
      }
    })();
    return () => { cancelled = true; };
  }, [role, builtinDefaultKeys]);

  const toggleThemeKey = (key) => {
    setAllowedThemeKeys((prev) => (
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    ));
  };

  const selectAllBuiltin = () => {
    setAllowedThemeKeys((prev) => [...new Set([...prev, ...builtinDefaultKeys])]);
  };

  const selectAllCatalog = () => {
    setAllowedThemeKeys(paletteCatalog.map((row) => row.key));
  };

  const handleSave = async () => {
    setSaving(true);
    setStatus('');
    try {
      const criteria = JSON.parse(criteriaText || '{}');
      const ops = JSON.parse(opsText || '{}');
      await saveRoleCriteria(role, criteria, { component: 'AdminRoleCriteria' });
      await saveRoleComponentOps(role, ops, { component: 'AdminRoleCriteria' });
      await saveRoleAppearanceThemes(
        role,
        { allowedThemeKeys },
        { component: 'AdminRoleCriteria' }
      );
      setStatus(`Saved baseline for ${role}`);
    } catch (error) {
      setStatus(error?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="talia-report admin-role-criteria" role="region" aria-label="Role criteria">
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">Role criteria &amp; operations</h2>
          <p className="talia-report__subtitle">
            Role baseline global criteria, Operations allow-list, and Style palette themes for this role.
            Built-in palettes are the default set; promote a named profile in Themes admin to make it assignable here.
          </p>
        </div>
      </header>
      <div className="talia-report__controls" aria-label="Role selector">
        <label className="dashboard-form-label" htmlFor="admin-role-criteria-role">Role</label>
        <select
          id="admin-role-criteria-role"
          className="dashboard-form-input"
          value={role}
          onChange={(event) => setRole(event.target.value)}
        >
          {ROLES.map((entry) => (
            <option key={entry} value={entry}>{entry}</option>
          ))}
        </select>
        <button
          type="button"
          className="talia-btn talia-btn--primary"
          disabled={saving}
          onClick={handleSave}
        >
          {saving ? 'Saving…' : 'Save role baseline'}
        </button>
        {status ? <span className="dashboard-form-hint">{status}</span> : null}
      </div>
      <div className="talia-report__content admin-role-criteria__grid">
        <label className="dashboard-form-group">
          <span className="dashboard-form-label">Role global criteria (JSON)</span>
          <textarea
            className="dashboard-form-input"
            rows={16}
            value={criteriaText}
            onChange={(event) => setCriteriaText(event.target.value)}
            spellCheck={false}
          />
        </label>
        <label className="dashboard-form-group">
          <span className="dashboard-form-label">
            Role component ops allow-list (JSON)
            <span className="dashboard-form-hint">
              {' '}Catalog keys: {Object.keys(DEFAULT_COMPONENT_OPTIONS).join(', ')}
            </span>
          </span>
          <textarea
            className="dashboard-form-input"
            rows={16}
            value={opsText}
            onChange={(event) => setOpsText(event.target.value)}
            spellCheck={false}
          />
        </label>
        <div className="dashboard-form-group admin-role-criteria__themes">
          <span className="dashboard-form-label">Style palette themes for this role</span>
          <p className="dashboard-form-hint">
            Checked palettes appear in the header/sidebar Style menu for users with this role.
            Default when never saved: all built-in palettes.
          </p>
          <div className="admin-access__actions" style={{ marginBottom: 'var(--theme-component-gap-sm)' }}>
            <button type="button" className="talia-btn" onClick={selectAllBuiltin} disabled={saving}>
              Select all built-ins
            </button>
            <button type="button" className="talia-btn" onClick={selectAllCatalog} disabled={saving}>
              Select all (incl. registry)
            </button>
          </div>
          <ul className="admin-role-criteria__theme-list">
            {paletteCatalog.map((row) => (
              <li key={row.key}>
                <label className="dashboard-form-checkbox">
                  <input
                    type="checkbox"
                    checked={allowedThemeKeys.includes(row.key)}
                    onChange={() => toggleThemeKey(row.key)}
                    disabled={saving}
                  />
                  <span>
                    {row.label}
                    {' '}
                    <code>{row.key}</code>
                    {row.builtin ? ' · built-in' : ' · registry'}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

export default AdminRoleCriteriaPanel;
