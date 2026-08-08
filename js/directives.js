/* SpaceExpander — directives.js
   Assembly directives: optional, time-boxed objectives with rewards.

   Offers are generated FROM sim state (targets stay reachable-but-stretchy)
   and arrive through the decision framework ('directive_offer' def in
   data.js) — accept to track it, decline/ignore at zero cost. Progress is
   evaluated every `checkEveryYrs`; completion pays the reward, a missed
   deadline just logs. All tuning in SE.BALANCE.directives.

   INVARIANTS:
   • The offer decision's DEFAULT is decline, so headless runs never gain
     rewards — harness pacing stays comparable. (Offer GENERATION does
     consume RNG draws on schedule; that drift is accepted and the CLAUDE.md
     reference table reflects it.)
   • Directive ids come from a counter (state.directives.seq), NOT SE.uid(),
     to keep RNG use down to the offer rolls themselves.
   • Cumulative metrics (surveys, deliveries) measure against a `baseline`
     snapshotted at OFFER time.
   • New type: add a case to offerFor + directiveMetric, flavor below,
     knobs in SE.BALANCE.directives, a row in the harness report. */
'use strict';
(function (SE) {

  const BD = () => SE.BALANCE.directives;

  const FLAVOR = {
    survey:   { icon: '🛰️', name: 'Chart the Dark' },
    offworld: { icon: '🪐', name: 'Seed the Sky' },
    selfsuff: { icon: '🌱', name: 'Cut the Umbilical' },
    deliver:  { icon: '📦', name: 'The Long Lifeline' },
    techtier: { icon: '🔬', name: 'The Next Leap' },
  };

  // ---- reward helpers ----
  function rollReward(state, kinds) {
    const B = BD();
    const rates = SE.earthRates(state);
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    if (kind === 'materials') {
      return { kind, amount: Math.max(50, Math.round(rates.materials * B.materialsGrantYrsIncome / 10) * 10) };
    }
    if (kind === 'research') {
      return { kind, amount: Math.max(30, Math.round(rates.research * B.researchGrantYrsOutput / 5) * 5) };
    }
    return { kind: 'funding', boost: B.fundingBoost, yrs: B.fundingYrs };
  }

  SE.rewardText = function (reward) {
    if (reward.kind === 'materials') return `⛏️ ${SE.fmtNum(reward.amount)} materials`;
    if (reward.kind === 'research') return `🔬 ${SE.fmtNum(reward.amount)} research`;
    return `📈 production ×${reward.boost} for ${reward.yrs} years`;
  };

  function grantReward(state, reward) {
    if (reward.kind === 'materials') state.materials += reward.amount;
    else if (reward.kind === 'research') SE.tickResearch(state, reward.amount);
    else { state.prodModifier = reward.boost; state.prodModifierUntil = state.year + reward.yrs; }
  }

  function nice(v) {
    if (v >= 10000) { const m = Math.pow(10, Math.floor(Math.log10(v)) - 1); return Math.round(v / m) * m; }
    if (v >= 1000) return Math.round(v / 100) * 100;
    return Math.round(v / 50) * 50;
  }

  // ---- offer generation ----
  const surveyedCount = (state) => state.stars.filter(s => !s.isSol && s.surveyed).length;

  // Returns an offer spec for a type, or null if not applicable right now.
  SE.directiveOfferFor = function (state, typeId) {
    const B = BD();
    const year = state.year;
    const f = FLAVOR[typeId];
    switch (typeId) {
      case 'survey': {
        // Only systems already on the chart can be asked for — the Assembly
        // cannot set a target nobody has ever detected (js/galaxy.js).
        const unsurveyed = state.stars.filter(s => !s.isSol && !s.surveyed && SE.starKnown(s));
        if (!unsurveyed.length) return null;
        const span = B.surveyCount[1] - B.surveyCount[0];
        const count = Math.min(B.surveyCount[0] + Math.floor(Math.random() * (span + 1)), unsurveyed.length);
        const speed = Math.max(0.005, SE.bestDriveSpeed(state) * SE.hullById.skiff.speedMult);
        const dists = unsurveyed.map(s => s.distLy).sort((a, b) => a - b);
        const yrs = dists[count - 1] / speed * B.surveySlack + B.surveyBaseYrs;
        return { typeId, icon: f.icon, name: f.name,
          text: `Survey ${count} more star system${count > 1 ? 's' : ''}`,
          target: count, baseline: surveyedCount(state),
          deadlineYear: Math.ceil(year + yrs),
          reward: rollReward(state, ['materials', 'research']) };
      }
      case 'offworld': {
        if (!state.colonies.length && !state.ships.some(s => s.cls === 'colony')) return null;
        const cur = SE.totalOffworldPop(state);
        const target = nice(Math.max(B.offworldMin, cur * B.offworldMult));
        const yrs = B.offworldYrs[0] + Math.random() * (B.offworldYrs[1] - B.offworldYrs[0]);
        return { typeId, icon: f.icon, name: f.name,
          text: `Have ${SE.fmtNum(target)} souls living beyond Earth`,
          target, baseline: 0,
          deadlineYear: Math.ceil(year + yrs),
          reward: rollReward(state, ['funding']) };
      }
      case 'selfsuff': {
        if (!state.colonies.length || state.colonies.some(c => c.selfSufficient)) return null;
        const rates = SE.earthRates(state);
        return { typeId, icon: f.icon, name: f.name,
          text: 'Raise a colony to full self-sufficiency',
          target: 1, baseline: 0,
          deadlineYear: Math.ceil(year + B.selfSuffYrs),
          reward: { kind: 'research', amount: Math.max(60, Math.round(rates.research * B.selfSuffGrantYrsOutput / 5) * 5) } };
      }
      case 'deliver': {
        let gap = 0;
        for (const c of state.colonies) gap += Math.max(0, SE.colonyFoodNeed(state, c) - SE.colonyFoodProduction(state, c));
        if (gap <= 0.5) return null;
        const target = nice(Math.max(B.deliverMin, gap * B.deliverYrsOfGap));
        return { typeId, icon: f.icon, name: f.name,
          text: `Deliver ${SE.fmtNum(target)} supplies to the colonies`,
          target, baseline: state.stats.delivered || 0,
          deadlineYear: Math.ceil(year + B.deliverWindowYrs),
          reward: rollReward(state, ['materials']) };
      }
      case 'techtier': {
        let maxTier = 0;
        for (const id of state.researched) maxTier = Math.max(maxTier, SE.techById[id] ? SE.techById[id].tier : 0);
        const tier = maxTier + 1;
        if (tier > 5) return null;
        // Hidden techs (js/discoveries.js) are not on the tree yet, so the
        // Assembly cannot price a directive against one.
        const cheapest = Math.min(...SE.TECHS.filter(t => t.tier === tier && !t.hidden).map(t => t.cost));
        const rate = Math.max(0.1, SE.earthRates(state).research);
        const yrs = SE.clamp(cheapest / rate * B.techTierSlack + B.techTierBaseYrs, 15, 120);
        return { typeId, icon: f.icon, name: f.name, tier,
          text: `Complete any tier-${tier} technology`,
          target: 1, baseline: 0,
          deadlineYear: Math.ceil(year + yrs),
          reward: rollReward(state, ['materials', 'funding']) };
      }
    }
    return null;
  };

  const TYPE_WEIGHTS = [
    { id: 'survey', w: 14 }, { id: 'offworld', w: 10 }, { id: 'selfsuff', w: 8 },
    { id: 'deliver', w: 10 }, { id: 'techtier', w: 10 },
  ];

  SE.generateDirectiveOffer = function (state) {
    // one weighted pick, then fall through the rest so a non-applicable
    // type can't stall offers
    const first = SE.weightedPick(Math.random, TYPE_WEIGHTS).id;
    const order = [first, ...TYPE_WEIGHTS.map(t => t.id).filter(id => id !== first)];
    for (const id of order) {
      if (state.directives.active.some(d => d.typeId === id)) continue; // no duplicates
      const offer = SE.directiveOfferFor(state, id);
      if (offer) return offer;
    }
    return null;
  };

  // ---- progress ----
  SE.directiveMetric = function (state, d) {
    switch (d.typeId) {
      case 'survey': return surveyedCount(state) - d.baseline;
      case 'offworld': return SE.totalOffworldPop(state);
      case 'selfsuff': return state.colonies.some(c => c.selfSufficient) ? 1 : 0;
      case 'deliver': return (state.stats.delivered || 0) - d.baseline;
      case 'techtier': return state.researched.some(id => SE.techById[id] && SE.techById[id].tier >= d.tier) ? 1 : 0;
    }
    return 0;
  };

  SE.directiveProgress = function (state, d) {
    const cur = SE.directiveMetric(state, d);
    return { cur, pct: SE.clamp(d.target > 0 ? cur / d.target : 0, 0, 1) };
  };

  SE.acceptDirective = function (state, offer) {
    const D = state.directives;
    const d = Object.assign({}, offer, { id: 'dir' + (++D.seq), issuedYear: state.year });
    D.active.push(d);
    SE.log(state, 'milestone', `📋 Directive accepted: ${d.text} by ${d.deadlineYear}. Reward: ${SE.rewardText(d.reward)}.`);
    return d;
  };

  // ---- master tick ----
  SE.tickDirectives = function (state) {
    const B = BD();
    const D = state.directives;
    if (!D) return;

    // new offers on schedule
    if (state.year >= D.nextOfferYear) {
      D.nextOfferYear = state.year + B.offerIntervalYrs + Math.random() * B.offerJitterYrs;
      if (D.active.length < B.maxActive) {
        const offer = SE.generateDirectiveOffer(state);
        if (offer) {
          SE.queueDecision(state, 'directive_offer', {
            name: 'Earth', offer,
            title: `Assembly Directive: ${offer.name}`,
            prompt: `The Earth Assembly proposes: ${offer.text}, by ${offer.deadlineYear} `
              + `(${offer.deadlineYear - Math.floor(state.year)} years). `
              + `Reward on completion: ${SE.rewardText(offer.reward)}.`,
          });
        }
      }
    }

    // progress & deadlines (throttled)
    if (state.year < (D.nextCheckYear || 0)) return;
    D.nextCheckYear = state.year + B.checkEveryYrs;
    for (const d of D.active.slice()) {
      if (SE.directiveMetric(state, d) >= d.target) {
        D.active.splice(D.active.indexOf(d), 1);
        D.done++;
        grantReward(state, d.reward);
        SE.log(state, 'milestone', `📋 ✓ Directive fulfilled: ${d.text}. The Assembly delivers: ${SE.rewardText(d.reward)}.`);
        SE.notify(state, `Directive fulfilled: ${d.name}`, 'milestone');
      } else if (state.year > d.deadlineYear) {
        D.active.splice(D.active.indexOf(d), 1);
        D.failed++;
        SE.log(state, 'event', `📋 ✕ Directive lapsed: ${d.text} (deadline ${d.deadlineYear}). The Assembly notes it quietly.`);
        SE.notify(state, `Directive lapsed: ${d.name}`, 'info');
      }
    }
  };

})(window.SE);
