/** Combines Touch/No Touch RISE and FALL research into a default BOTH ticket. */
function combineStats(a, b) {
  const signals = (a?.signals || 0) + (b?.signals || 0), wins = (a?.wins || 0) + (b?.wins || 0), losses = (a?.losses || 0) + (b?.losses || 0);
  return { signals, wins, losses, winRate: signals ? wins / signals : null, netUnits: (a?.netUnits || 0) + (b?.netUnits || 0),
    wilsonLower99: Math.min(a?.wilsonLower99 ?? 0, b?.wilsonLower99 ?? 0), maxDrawdownUnits: (a?.maxDrawdownUnits || 0) + (b?.maxDrawdownUnits || 0) };
}

export function combineSyntheticTouchCandidates(rows = []) {
  const groups = new Map(), output = rows.filter(row => row.contractFamily !== 'TOUCH_NO_TOUCH');
  for (const row of rows.filter(item => item.contractFamily === 'TOUCH_NO_TOUCH')) {
    const key = [row.id, row.contractType, row.semanticType, row.duration, row.durationUnit].join('|');
    const group = groups.get(key) || {}; group[row.direction] = row; groups.set(key, group);
  }
  for (const group of groups.values()) {
    const rise = group.RISE, fall = group.FALL;
    if (!rise || !fall || !rise.economics?.approved || !fall.economics?.approved || !rise.walkForward?.validated || !fall.walkForward?.validated) continue;
    const askPrice = Math.max(rise.quote.askPrice, fall.quote.askPrice), payout = Math.min(rise.quote.payout, fall.quote.payout);
    if (!(payout > askPrice)) continue;
    const research = { status: 'RESEARCH_RESULT', train: combineStats(rise.research.train, fall.research.train), test: combineStats(rise.research.test, fall.research.test),
      executionAuthorized: false, validityLabel: 'NON VALIDÉ' };
    const aggregate = combineStats(rise.walkForward.aggregate, fall.walkForward.aggregate);
    const walkForward = { status: 'WALK_FORWARD_VALIDATED_BOTH_DIRECTIONS', validated: true,
      validatedFolds: Math.min(rise.walkForward.validatedFolds, fall.walkForward.validatedFolds), foldCount: Math.max(rise.walkForward.foldCount, fall.walkForward.foldCount),
      aggregate, executionAuthorized: false, validityLabel: 'NON VALIDÉ', directions: { RISE: rise.walkForward, FALL: fall.walkForward } };
    output.push({ ...rise, direction: 'BOTH', barrier: { RISE: rise.barrier, FALL: fall.barrier }, research, walkForward,
      quote: { askPrice, payout, currency: rise.quote.currency, askPriceBasis: 'WORST_CASE', payoutBasis: 'WORST_CASE', longcode: 'Propositions séparées RISE et FALL — consulter les deux longcodes ci-dessous.' },
      economics: { approved: true, reason: 'Les deux directions disposent chacune d’une proposition live et d’un walk-forward admissible.',
        expectedNetPerStake: Math.min(rise.economics.expectedNetPerStake, fall.economics.expectedNetPerStake),
        lowerProbability: Math.min(rise.economics.lowerProbability, fall.economics.lowerProbability),
        breakEvenProbability: Math.max(rise.economics.breakEvenProbability, fall.economics.breakEvenProbability),
        payoutMultiplier: askPrice > 0 ? payout / askPrice : null, netWinAmount: Math.min(rise.economics.netWinAmount, fall.economics.netWinAmount),
        netLossAmount: -askPrice, confidenceLevel: .99, validityLabel: 'NON VALIDÉ', executionAuthorized: false },
      directionQuotes: { RISE: { barrier: rise.barrier, quote: rise.quote, economics: rise.economics }, FALL: { barrier: fall.barrier, quote: fall.quote, economics: fall.economics } },
      status: 'DEMO_TEST_REQUIRED', validityLabel: 'NON VALIDÉ', executionAuthorized: false });
  }
  return output;
}
