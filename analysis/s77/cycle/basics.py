# Post-S77 (Chris's mono-colour cycle): how soon does a deck control two, and four, basics of ONE type?
# One land a turn, no mulligans, no card draw beyond the draw step, averaged over play and draw. When both types are
# in hand the player plays the cycle's type first ("a-first": the best case for the card) or keeps the two even ("even").
import random, sys
def run(deck, lands_a, lands_b, other_lands, policy, trials=60000, turns=10, seed=7):
    rng = random.Random(seed)
    cards = ['a'] * lands_a + ['b'] * lands_b + ['o'] * other_lands + ['s'] * (deck - lands_a - lands_b - other_lands)
    got2 = [0] * (turns + 1); got4 = [0] * (turns + 1); src4 = [0] * (turns + 1)
    for t in range(trials):
        rng.shuffle(cards); on_draw = t % 2; hand = cards[:7]; nxt = 7; a = b = o = 0
        for turn in range(1, turns + 1):
            if turn > 1 or on_draw: hand.append(cards[nxt]); nxt += 1
            ha, hb, ho = hand.count('a'), hand.count('b'), hand.count('o')
            pick = None
            if policy == 'a-first': pick = 'a' if ha else ('o' if ho else ('b' if hb else None))
            else:
                opts = [x for x, n in (('a', ha), ('b', hb), ('o', ho)) if n]
                if opts: pick = min(opts, key=lambda x: {'a': a, 'b': b, 'o': o + 0.5}[x])
            if pick: hand.remove(pick); a += pick == 'a'; b += pick == 'b'; o += pick == 'o'
            if a >= 2: got2[turn] += 1
            if a >= 4: got4[turn] += 1
            if a + o >= 4: src4[turn] += 1
    pct = lambda v: [round(100 * x / trials) for x in v[1:]]
    med = lambda v: next((i for i in range(1, turns + 1) if v[i] * 2 >= trials), None)
    return pct(got2), pct(got4), pct(src4), med(got2), med(got4), med(src4)
def table(title, deck, rows, policy):
    print(f"\n{title} — {policy}")
    print("split | two by T3 | T4 | T5 | median turn for two | four by T4 | T5 | T6 | T7 | T8 | T10 | median turn for four | four SOURCES by T4 | T6")
    for label, a, b, o in rows:
        g2, g4, s4, m2, m4, ms = run(deck, a, b, o, policy)
        print(f"{label} | {g2[2]} | {g2[3]} | {g2[4]} | {m2} | {g4[3]} | {g4[4]} | {g4[5]} | {g4[6]} | {g4[7]} | {g4[9]} | {m4 or '>10'} | {s4[3]} | {s4[5]}")
LIM = [("17/0", 17, 0, 0), ("11/6", 11, 6, 0), ("10/7", 10, 7, 0), ("9/8", 9, 8, 0), ("8/9", 8, 9, 0), ("7/10", 7, 10, 0), ("6/11", 6, 11, 0)]
CON = [("23 basics", 23, 0, 0), ("20 + 4 other", 20, 0, 4), ("12/8 + 4 duals", 12, 8, 4), ("10/10 + 4 duals", 10, 10, 4), ("8/8 + 8 duals", 8, 8, 8), ("5 + 19 others (three colours)", 5, 0, 19)]
for pol in ("a-first", "even"):
    table("Limited: 40 cards, 17 lands (the builder's split floors at 6)", 40, LIM, pol)
table("Constructed: 60 cards, 24 lands ('duals' are sources of the colour, not basics)", 60, CON, "a-first")
