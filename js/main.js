/* SpaceExpander — main.js
   Bootstrap + main loop. */
'use strict';
(function (SE) {

  let state = null;
  let lastTime = 0;
  let autosaveTimer = 0;

  function boot() {
    const canvas = document.getElementById('map');
    SE.render.init(canvas);

    const startNew = () => {
      state = SE.newGame();
      SE.ui.setState(state);
      SE.ui.renderTopBar();
      SE.ui.renderSelection(true);
      SE.ui.renderTab(true);
    };
    const startContinue = () => {
      const loaded = SE.loadGame();
      if (loaded) {
        state = loaded;
        SE.ui.setState(state);
        SE.notify(state, 'Welcome back, Director. The year is ' + SE.fmtYear(state.year) + '.', 'info');
      } else {
        state = SE.newGame();
        SE.ui.setState(state);
      }
      SE.ui.renderTopBar();
      SE.ui.renderSelection(true);
      SE.ui.renderTab(true);
    };

    // temp state so input handlers never see null
    state = SE.newGame();
    SE.ui.setState(state);
    SE.ui.initInput(canvas);
    SE.ui.initTabs();
    SE.ui.renderTopBar();
    SE.ui.renderSelection(true);
    SE.ui.renderTab(true);

    SE.ui.showIntro(startNew, SE.hasSave() ? startContinue : null);

    // menu buttons
    document.getElementById('btn-save').onclick = () => SE.saveGame(state);
    document.getElementById('btn-export').onclick = () => SE.exportSave(state);
    document.getElementById('btn-import').onclick = () => document.getElementById('import-file').click();
    document.getElementById('import-file').onchange = (e) => {
      if (e.target.files[0]) SE.importSave(e.target.files[0], (loaded) => {
        state = loaded;
        SE.ui.setState(state);
        SE.ui.renderTopBar(); SE.ui.renderSelection(true); SE.ui.renderTab(true);
        SE.notify(state, 'Save imported.', 'good');
      });
      e.target.value = '';
    };
    document.getElementById('btn-new').onclick = () => {
      if (confirm('Abandon this timeline and start a new game?')) {
        SE.deleteSave();
        state = SE.newGame();
        SE.ui.setState(state);
        SE.ui.renderTopBar(); SE.ui.renderSelection(true); SE.ui.renderTab(true);
      }
    };

    requestAnimationFrame(loop);
  }

  function loop(t) {
    const realDt = Math.min(0.1, (t - lastTime) / 1000 || 0.016);
    lastTime = t;

    SE.advance(state, realDt);
    SE.render.draw(state, SE.ui.getHover());
    SE.ui.update(realDt);

    autosaveTimer += realDt;
    if (autosaveTimer > SE.CONST.AUTOSAVE_SECS) {
      autosaveTimer = 0;
      SE.saveGame(state, true);
    }

    requestAnimationFrame(loop);
  }

  // expose for console debugging / tests
  SE.getState = () => state;
  SE.setStateForTest = (s) => { state = s; SE.ui.setState(s); };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else boot();

})(window.SE);
