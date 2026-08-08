/* SpaceExpander — decisions.js
   Interactive decision framework.

   Certain events queue a PENDING DECISION instead of resolving instantly
   (defs in SE.DECISIONS in data.js, magnitudes in SE.BALANCE.decisions).

   • In the browser, SE.onDecisionQueued (installed by ui.js) requests a
     pause; ui.js pops a modal and calls SE.resolveDecision with the chosen
     option. Unanswered decisions (e.g. from an imported save) expire after
     `expireYears` and take the default.
   • Headless / no UI hook: the DEFAULT option is applied immediately and
     synchronously. Every default reproduces the pre-framework behavior of
     its event, so `tools/headless.js` pacing is unchanged by this system.
   • `state.autoDirectives` (the Chronicle tab's standing-order toggle) makes
     directive offers resolve as ACCEPT the same way — inline, unpaused.
     It defaults to false, so headless runs still decline everything.

   INVARIANTS:
   • Any RNG a decision's outcome depends on is rolled AT QUEUE TIME and
     stored in pd.data (so headless RNG streams match the old event code
     call-for-call, and resolving late doesn't reroll severity). The one
     exception is an explicitly-gambling option (drive hotfix), which only
     runs when a human picks it.
   • Appliers must tolerate a vanished target (ship arrived/destroyed,
     colony perished) — resolve as a no-op.
   • New decision: add def in data.js, magnitudes in SE.BALANCE.decisions,
     queue it from the event site, handle `defId:optionId` pairs in
     SE.applyDecisionOption, cover it in the harness `decisions` report. */
'use strict';
(function (SE) {

  const BD = () => SE.BALANCE.decisions;

  SE.decisionById = {};
  for (const d of SE.DECISIONS) SE.decisionById[d.id] = d;

  function defaultOption(def) {
    return def.options.find(o => o.default) || def.options[0];
  }

  // ---- the command window (Phase 6, js/comms.js) ----------------------
  // Where a decision is HAPPENING — the place its news has to travel from,
  // and the place an answer has to travel back to. Null means Earth or Sol:
  // the Director is in the room and nothing is delayed.
  function decisionSource(state, pd) {
    if (pd.data.colonyId !== undefined) return state.colonies.find(c => c.id === pd.data.colonyId) || null;
    if (pd.data.shipId !== undefined) return state.ships.find(s => s.id === pd.data.shipId) || null;
    return null;
  }

  SE.decisionLag = function (state, pd) {
    const src = decisionSource(state, pd);
    return src ? SE.commsSrcLag(state, src) : 0;
  };

  // How long this situation can wait for an answer from Earth.
  SE.decisionWindow = function (def) {
    return (def && def.window !== undefined) ? def.window : SE.BALANCE.comms.defaultWindowYrs;
  };

  // Log something a decision DID. If it happened out there, it is news and
  // travels home like any other news — including the toast, or the alert
  // would arrive years before the dispatch explaining it.
  function dlog(state, pd, kind, msg, toast) {
    const src = decisionSource(state, pd);
    if (src) { SE.logFrom(state, src, kind, msg, toast); return; }
    SE.log(state, kind, msg, pd.lag ? pd.year : undefined);
    if (toast) SE.notify(state, toast.msg, toast.kind);
  }

  // The Sol stage a 'sol'-scoped decision is about — null if it finished or
  // was abandoned while the Director was thinking.
  function solJob(state, siteId) {
    const q = (state.sol && state.sol.queue) || [];
    return q.find(j => j.siteId === siteId) || null;
  }

  // ---- queue ----
  // data: severity rolls + target refs ({shipId, colonyId, name, frac, …}).
  SE.queueDecision = function (state, defId, data) {
    const def = SE.decisionById[defId];
    if (!def) return;
    const pd = {
      defId,
      year: state.year,
      expireYear: state.year + BD().expireYears,
      data: data || {},
    };
    // Standing order on directives: the Director has delegated Assembly
    // business to staff. Accepted on the spot, no modal, no pause — the
    // clock never stops for an invitation that costs nothing to fail.
    // (Like the headless path, no SE.uid() here: this decision never
    // becomes a pending item, so it must not consume a draw.)
    if (defId === 'directive_offer' && state.autoDirectives) {
      SE.applyDecisionOption(state, pd, 'accept');
      return;
    }
    if (!SE.onDecisionQueued) {
      // No UI (headless, or hook not installed): default, immediately.
      // NOTE: no SE.uid() here — uid consumes an RNG draw, and headless
      // runs must keep the exact random stream of the pre-decision code.
      SE.applyDecisionOption(state, pd, defaultOption(def).id);
      return;
    }

    // ---- THE COMMAND WINDOW ------------------------------------------
    // A crisis somewhere else cannot pause for a conversation that takes
    // decades. If the round trip to the Director does not fit inside what
    // the situation can bear, the people on the ground decide for
    // themselves — and Earth reads about it when the light gets here.
    const lag = SE.decisionLag(state, pd);
    if (lag > 0.01) {
      pd.lag = lag;
      const src = decisionSource(state, pd);
      if (lag * 2 > SE.decisionWindow(def)) {
        // Local authority. Deliberately the SAME code path headless takes:
        // the default option, applied on the spot, and NO SE.uid() draw.
        const opt = defaultOption(def);
        SE.applyDecisionOption(state, pd, opt.id);
        SE.logFrom(state, src, 'event',
          `${def.icon} ${pd.data.name || 'The frontier'}: ${pd.data.title || def.title} — ${SE.fmtDur(lag * 2)} is too long to wait on Earth. They chose for themselves: ${opt.label.toLowerCase()}.`);
        return;
      }
      // Earth CAN be consulted — but not yet. The news is still crossing.
      // The id comes from the comms counter, never SE.uid: js/comms.js is
      // draw-free and revealing a decision must not move the RNG stream.
      const c = SE.commsState(state);
      pd.id = 'd' + (c.seq = (c.seq || 0) + 1);
      c.held.push({ pd, revealYear: state.year + lag });
      return;
    }

    pd.id = SE.uid();
    state.pendingDecisions.push(pd);
    const title = pd.data.title || def.title; // offers override per-instance
    SE.log(state, 'event', `${def.icon} ${pd.data.name && pd.data.name !== 'Earth' ? pd.data.name + ': ' : ''}${title} — awaiting your directive.`);
    SE.onDecisionQueued(state, pd);
  };

  // ---- a held decision's news finally lands (called from SE.tickComms) ----
  // The event fired years ago; the severity was rolled then and is carried in
  // pd.data, so nothing about it is re-decided now. What arrives is the
  // question — and the clock on answering it starts here.
  SE.revealHeldDecision = function (state, h) {
    const pd = h.pd;
    const def = SE.decisionById[pd.defId];
    if (!def) return;
    pd.expireYear = state.year + BD().expireYears;
    pd.arrivedYear = state.year;
    state.pendingDecisions.push(pd);
    SE.log(state, 'event',
      `${def.icon} 📡 ${pd.data.name ? pd.data.name + ': ' : ''}${pd.data.title || def.title} — sent ${SE.fmtYear(pd.year)}, ${SE.fmtDur(pd.lag)} ago. Your answer will take another ${SE.fmtDur(pd.lag)} to reach them.`,
      pd.year);
    if (SE.onDecisionQueued) SE.onDecisionQueued(state, pd);
  };

  // ---- expiry (called from SE.tick) ----
  SE.tickDecisions = function (state) {
    if (!state.pendingDecisions || !state.pendingDecisions.length) return;
    for (const pd of state.pendingDecisions.slice()) {
      if (state.year >= pd.expireYear) {
        const def = SE.decisionById[pd.defId];
        const idx = state.pendingDecisions.indexOf(pd);
        if (idx >= 0) state.pendingDecisions.splice(idx, 1);
        if (pd.lag > 0.01) {
          // They waited as long as they could and then acted. Sending the
          // default course now would be a letter arriving after the funeral.
          SE.log(state, 'event', `${def.icon} No directive on "${pd.data.title || def.title}" — by now they will have handled it themselves.`);
          SE.applyDecisionOption(state, pd, defaultOption(def).id);
        } else {
          SE.log(state, 'event', `${def.icon} No directive on "${pd.data.title || def.title}" — the default course was taken.`);
          SE.applyDecisionOption(state, pd, defaultOption(def).id);
        }
      }
    }
  };

  // ---- resolution ----
  SE.resolveDecision = function (state, pd, optionId) {
    const def = SE.decisionById[pd.defId];
    if (!def) return;
    const idx = state.pendingDecisions.indexOf(pd);
    if (idx >= 0) state.pendingDecisions.splice(idx, 1);
    const opt = def.options.find(o => o.id === optionId) || defaultOption(def);
    // If the chosen option is no longer payable/valid, fall back to default.
    const info = SE.decisionOptionInfo(state, pd, opt);
    const chosen = info.enabled ? opt.id : defaultOption(def).id;
    // The Director's answer is a message like any other: it has to go back
    // out. By the time it lands the world will have moved on — which is why
    // every applier below tolerates a target that no longer exists.
    if (pd.lag > 0.01) {
      const target = pd.data.colonyId !== undefined ? { colonyId: pd.data.colonyId }
        : pd.data.shipId !== undefined ? { shipId: pd.data.shipId } : {};
      const r = SE.issueOrder(state, 'decision', Object.assign({
        pd, optionId: chosen, name: pd.data.name,
        label: `${pd.data.title || def.title} — ${opt.label}`,
      }, target));
      if (!r.ok) SE.applyDecisionOption(state, pd, chosen);  // nobody left to tell
      return;
    }
    SE.applyDecisionOption(state, pd, chosen);
  };

  // ---- per-option UI metadata: dynamic cost text & availability ----
  SE.decisionOptionInfo = function (state, pd, opt) {
    const B = BD();
    let costText = '', enabled = true;
    if (pd.defId === 'earth_turmoil' && opt.id === 'appease') {
      const cost = Math.round(state.materials * B.turmoilAppeaseMatFrac);
      enabled = state.materials >= B.turmoilAppeaseMatMin;
      costText = `⛏️ ${SE.fmtNum(cost)} materials`;
    }
    if (pd.defId === 'colony_unrest' && opt.id === 'airlift') {
      const colony = state.colonies.find(c => c.id === pd.data.colonyId);
      const cost = colony ? colony.population * B.unrestAirliftSupPerPop : 0;
      enabled = !!colony && state.supplies >= cost;
      costText = `📦 ${SE.fmtNum(cost)} supplies`;
    }
    if (pd.defId === 'sol_incident' && opt.id === 'emergency') {
      enabled = state.materials >= (pd.data.bail || 0);
      costText = `⛏️ ${SE.fmtNum(pd.data.bail || 0)} materials`;
    }
    if (pd.defId === 'sol_dispute' && opt.id === 'charter') {
      enabled = state.supplies >= (pd.data.supCost || 0);
      costText = `📦 ${SE.fmtNum(pd.data.supCost || 0)} supplies`;
    }
    return { costText, enabled };
  };

  // ---- effect application ----
  // Every `default` branch here is a faithful port of the event's original
  // non-interactive code — change them only alongside a balance decision.
  SE.applyDecisionOption = function (state, pd, optionId) {
    const B = BD();
    const BE = SE.BALANCE.earth;
    const E = SE.BALANCE.events;
    const key = pd.defId + ':' + optionId;
    const ship = pd.data.shipId ? state.ships.find(s => s.id === pd.data.shipId) : null;
    const colony = pd.data.colonyId ? state.colonies.find(c => c.id === pd.data.colonyId) : null;

    switch (key) {
      // ---- Earth: political turmoil ----
      case 'earth_turmoil:austerity':
        state.prodModifier = BE.turmoilCut;
        state.prodModifierUntil = state.year + BE.eventDurationYrs;
        dlog(state, pd, 'event', `📉 Earth: budgets slashed — production ×${BE.turmoilCut} for ${BE.eventDurationYrs} years.`);
        break;
      case 'earth_turmoil:appease': {
        const cost = Math.round(state.materials * B.turmoilAppeaseMatFrac);
        state.materials = Math.max(0, state.materials - cost);
        state.prodModifier = B.turmoilAppeaseCut;
        state.prodModifierUntil = state.year + B.turmoilAppeaseYrs;
        dlog(state, pd, 'event', `🤝 Earth: ${SE.fmtNum(cost)} materials buy political peace — production ×${B.turmoilAppeaseCut} for ${B.turmoilAppeaseYrs} years.`);
        break;
      }

      // ---- Ship: mutiny ----
      case 'ship_mutiny:crackdown': {
        if (!ship) break;
        const remaining = Math.max(0, ship.arriveYear - state.year);
        ship.arriveYear += remaining * pd.data.slow;
        dlog(state, pd, 'event', `✊ ${ship.name}: order restored, but the voyage lengthens by ${SE.fmtDur(remaining * pd.data.slow)}.`);
        break;
      }
      case 'ship_mutiny:concede':
        if (!ship) break;
        ship.comfort = Math.min(100, ship.comfort + B.mutinyConcedeComfort);
        ship.supplies *= (1 - B.mutinyConcedeSupplyFrac);
        dlog(state, pd, 'good', `🕊️ ${ship.name}: reforms concede a stake in the mission — comfort +${B.mutinyConcedeComfort}, supplies −${Math.round(B.mutinyConcedeSupplyFrac * 100)}%.`);
        break;

      // ---- Ship: drive malfunction ----
      case 'ship_drive:safe': {
        if (!ship) break;
        const remaining = Math.max(0, ship.arriveYear - state.year);
        const delay = remaining * pd.data.delayFrac;
        ship.arriveYear += delay;
        dlog(state, pd, 'event', `🔥 ${ship.name}: drive rebuilt safely — ETA slips ${SE.fmtDur(delay)}.`);
        break;
      }
      case 'ship_drive:hotfix': {
        if (!ship) break;
        const remaining = Math.max(0, ship.arriveYear - state.year);
        if (Math.random() < B.driveHotfixFailChance) {
          const dmg = B.driveHotfixHullDmg[0] + Math.random() * B.driveHotfixHullDmg[1];
          ship.hull -= dmg;
          const delay = remaining * pd.data.delayFrac * B.driveHotfixFailDelayMult;
          ship.arriveYear += delay;
          if (ship.hull <= 0) {
            dlog(state, pd, 'danger', `💥 ${ship.name}: the hot restart tore the drive apart. Lost with all hands.`,
              { msg: `${ship.name} destroyed!`, kind: 'bad' });
            state.ships.splice(state.ships.indexOf(ship), 1);
          } else {
            dlog(state, pd, 'danger', `🔥 ${ship.name}: hot restart FAILED — hull −${Math.round(dmg)}, ETA slips ${SE.fmtDur(delay)}.`);
          }
        } else {
          dlog(state, pd, 'good', `⚡ ${ship.name}: hot restart holds — no delay at all. Engineering takes a bow.`);
        }
        break;
      }

      // ---- Colony: epidemic ----
      case 'colony_disease:endure': {
        if (!colony) break;
        const loss = SE.demo.kill(colony.demo, pd.data.frac);
        colony.population = SE.demo.total(colony.demo);
        colony.morale -= 0.1;
        dlog(state, pd, 'event', `🦠 ${colony.name}: epidemic runs its course — ${SE.fmtNum(loss)} lost.`);
        break;
      }
      case 'colony_disease:quarantine': {
        if (!colony) break;
        const loss = SE.demo.kill(colony.demo, pd.data.frac * B.quarantineDeathMult);
        colony.population = SE.demo.total(colony.demo);
        colony.morale = Math.max(0.05, colony.morale - B.quarantineMorale);
        dlog(state, pd, 'event', `🚧 ${colony.name}: hard quarantine — ${SE.fmtNum(loss)} lost, but the districts seethe behind sealed doors.`);
        break;
      }

      // ---- Assembly directive offers (js/directives.js) ----
      case 'directive_offer:accept':
        if (pd.data.offer) SE.acceptDirective(state, pd.data.offer);
        break;
      case 'directive_offer:decline':
        dlog(state, pd, 'info', `📋 Directive declined: ${pd.data.offer ? pd.data.offer.text : 'the proposal'}. The Assembly moves on.`);
        break;

      // ---- Sol: construction accident (js/sol.js) ----
      // The target may have finished or been abandoned while the Director
      // thought about it — then there is simply nothing to set back.
      case 'sol_incident:absorb': {
        const job = solJob(state, pd.data.siteId);
        if (job) {
          const lost = Math.min(job.progress, pd.data.loss || 0);
          job.progress -= lost;
          dlog(state, pd, 'event', `${pd.data.icon || '🛠️'} ${pd.data.name}: the accident costs ${SE.fmtDur(lost / Math.max(1e-6, SE.solBuildOutput(state)))} of finished work.`);
        } else if (pd.data.matLoss) {
          state.materials = Math.max(0, state.materials - pd.data.matLoss);
          dlog(state, pd, 'event', `${pd.data.icon || '🛠️'} ${pd.data.name}: repairs consume ${SE.fmtNum(pd.data.matLoss)} materials.`);
        }
        break;
      }
      case 'sol_incident:emergency': {
        const job = solJob(state, pd.data.siteId);
        const bail = pd.data.bail || 0;
        const paid = Math.min(state.materials, bail);
        state.materials -= paid;
        // Underfunded relief still helps, pro rata — no all-or-nothing cliff.
        const short = bail > 0 ? 1 - paid / bail : 0;
        if (job && short > 0) job.progress = Math.max(0, job.progress - (pd.data.loss || 0) * short);
        dlog(state, pd, short > 0.01 ? 'event' : 'good',
          `${pd.data.icon || '🛠️'} ${pd.data.name}: ${SE.fmtNum(paid)} materials of replacement hardware fly out — the schedule ${short > 0.01 ? 'mostly holds' : 'holds'}.`);
        break;
      }

      // ---- Sol: settlement petition ----
      case 'sol_dispute:hold': {
        const sol = SE.solState(state);
        sol.strikeUntil = state.year + SE.BALANCE.sol.strikeYrs;
        dlog(state, pd, 'event', `✊ ${pd.data.name}: Earth holds the line — construction across Sol runs at ×${SE.BALANCE.sol.strikeMult} for ${SE.BALANCE.sol.strikeYrs} years.`);
        break;
      }
      case 'sol_dispute:charter': {
        const cost = pd.data.supCost || 0;
        const paid = Math.min(state.supplies, cost);
        state.supplies -= paid;
        const short = cost > 0 ? 1 - paid / cost : 0;
        if (short > 0.01) {
          SE.solState(state).strikeUntil = state.year + SE.BALANCE.sol.strikeYrs * short;
        }
        dlog(state, pd, 'good', `🤝 ${pd.data.name}: a charter and ${SE.fmtNum(paid)} supplies of everything they had gone without. The settlements get a seat.`);
        break;
      }

      // ---- Colony: unrest ----
      case 'colony_unrest:wait':
        if (!colony) break;
        colony.morale = Math.max(0.05, colony.morale - E.colonyUnrestMorale);
        dlog(state, pd, 'event', `📢 ${colony.name}: unrest — morale falls.`);
        break;
      case 'colony_unrest:airlift': {
        if (!colony) break;
        const cost = colony.population * B.unrestAirliftSupPerPop;
        state.supplies = Math.max(0, state.supplies - cost);
        colony.morale = Math.min(1, colony.morale + B.unrestAirliftMorale);
        dlog(state, pd, 'good', `🎁 ${colony.name}: comforts from home — ${SE.fmtNum(cost)} supplies spent, morale rises.`);
        break;
      }
    }
  };

})(window.SE);
