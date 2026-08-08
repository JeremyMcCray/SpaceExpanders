/* SpaceExpander — save.js
   localStorage autosave + manual save/load + JSON export/import. */
'use strict';
(function (SE) {

  const KEY = 'spaceexpander_save_v1';
  // Single source of truth lives in data.js (SE.SAVE_VERSION) so sim.js can
  // stamp the same number. There are NO migrations: a save from any other
  // version is refused and the player starts fresh. The game is in rapid
  // development; carrying migrations forward costs more than it buys.
  // (See CLAUDE.md — "Saves are disposable".)

  SE.saveGame = function (state, silent) {
    try {
      const data = JSON.stringify(serialize(state));
      localStorage.setItem(KEY, data);
      if (!silent) SE.notify(state, 'Game saved.', 'info');
      return true;
    } catch (e) {
      console.error('Save failed', e);
      if (!silent) SE.notify(state, 'Save failed: ' + e.message, 'bad');
      return false;
    }
  };

  // True only for a save this build can actually read, so the intro never
  // offers "Continue" on a stale timeline it would silently discard.
  SE.hasSave = function () {
    try {
      const data = localStorage.getItem(KEY);
      return !!data && JSON.parse(data).version === SE.SAVE_VERSION;
    } catch (e) { return false; }
  };

  SE.loadGame = function () {
    try {
      const data = localStorage.getItem(KEY);
      if (!data) return null;
      return deserialize(JSON.parse(data));
    } catch (e) {
      console.error('Load failed', e);
      return null;
    }
  };

  SE.deleteSave = function () {
    try { localStorage.removeItem(KEY); } catch (e) { /* noop */ }
  };

  SE.exportSave = function (state) {
    const data = JSON.stringify(serialize(state), null, 0);
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'spaceexpander_' + Math.floor(state.year) + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    SE.notify(state, 'Save exported.', 'info');
  };

  SE.importSave = function (file, cb) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        cb(deserialize(JSON.parse(reader.result)));
      } catch (e) {
        alert('Could not read save file: ' + e.message);
      }
    };
    reader.readAsText(file);
  };

  function serialize(state) {
    // toasts and transient fields are dropped
    const { toasts, logDirty, ...rest } = state;
    return rest;
  }

  function deserialize(obj) {
    if (obj.version !== SE.SAVE_VERSION) {
      throw new Error('save is from build v' + (obj.version || '?')
        + '; this build reads v' + SE.SAVE_VERSION + ' only — start a new game');
    }
    obj.toasts = [];
    obj.effects = SE.computeEffects(obj.researched || []);
    return obj;
  }

})(window.SE);
