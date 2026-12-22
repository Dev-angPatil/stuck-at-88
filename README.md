# Stuck at 0.88

A playable game about a real problem: on Kaggle, 0.50 to 0.88 takes an afternoon, and 0.88 to 0.91 takes forever.

You have 48 in-game hours to reach the top 5 of a competition that predicts which food orders arrive late. The obvious moves shoot you to 0.88 and then stop working. To get past the wall, look at what your model gets wrong, form a theory, and type it in plain words. It becomes a real column, your model retrains with it, and you see whether you were right.

## What is real

- **The training.** Logistic regression and gradient-boosted trees are written from scratch in TypeScript and train in a web worker in your browser (`lib/model.ts`).
- **The scores.** Every score is the AUC on held-out orders. The public and private leaderboards are different held-out orders, so overfitting costs you at the end.
- **The wall.** Three patterns are planted in the data (`lib/data.ts`) in forms that trees can't easily find by themselves. Nothing caps your score. Run `npm run check:plateau` to see it.

The other 1,846 teams are simulated. Your rank comes from a fixed table in `lib/game.ts`.

## What the AI does

It translates a theory in plain words into one experiment from a small, checked set (`lib/ops.ts`). It isn't told what the patterns are, it is instructed not to hint, and it never sees or sets a score. Theories that are too vague get a question back and cost no hours.

If no AI model is reachable, a keyword matcher takes over and the game says so on screen.

## Run it

```bash
npm install
npm run dev
```

Set `GEMINI_API_KEY` to turn the AI on. For any other OpenAI-compatible provider, set `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL`.

## Known limits

- One dataset and one set of patterns, so a second run is easier than the first.
- Each theory becomes a single new column. You can't clean rows or change labels yet.

Built for LARPATHON on 22 December 2026.
