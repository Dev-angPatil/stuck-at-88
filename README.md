# Stuck at 0.88

A playable game about a real problem: on Kaggle, 0.50 to 0.88 takes an afternoon, and 0.88 to 0.91 takes forever.

You have 48 in-game hours to reach the top 5 of a competition that predicts which food orders arrive late. The obvious moves shoot you to 0.88 and then stop working. From there you can:

- **Study its mistakes.** Plot the model's errors by any column, or two columns against each other, and click a group to read its orders.
- **Tune the model.** Set the learning rate, depth, trees and more yourself, and watch the training and validation curves split.
- **Ask the forum.** Try 18 suggestions people really make, from pseudo-labelling to blending a neural net. Some help, some hurt.
- **Type your own idea** in plain words, then call how much it will help. Your call runs it. Call it right and you get an hour back.

When an idea makes the model worse, you fall to the score it really got and your last best model holds the rope. The private leaderboard at the end has no rope.

## What is real

- **The training.** Logistic regression, gradient-boosted trees, a random forest and a small neural network are written from scratch in TypeScript and train in a web worker in your browser (`lib/model.ts`).
- **The scores.** Every score is the AUC on held-out orders. The public and private leaderboards are different held-out orders, so overfitting costs you at the end. Each run also gets 3-fold cross-validation, which is the honest number to watch.
- **The wall.** Three patterns are planted in the data (`lib/data.ts`) in forms that trees can't easily find by themselves. Nothing caps your score. Run `npm run check:plateau` to see it, and `npm run check:ideas` to run every forum suggestion.
- **The code.** The Python shown for each experiment is the same idea in pandas and LightGBM. The game itself runs its TypeScript version.

The other 1,846 teams are simulated. Your rank comes from a fixed table in `lib/game.ts`.

## What the AI does

It translates an idea in plain words into one experiment from a checked set of 23: new columns, model blends, encodings, settings and data cleaning (`lib/ops.ts`). It isn't told what the patterns are, it is instructed not to hint, and it never sees or sets a score. Ideas that are too vague get a question back and cost no hours.

The reader is Gemini 3.5 Flash-Lite. If it fails or takes over three seconds, Gemini 3.1 Flash-Lite is asked too and the first good answer wins. If neither answers, a keyword matcher takes over and the game says so on screen.

## Run it

```bash
npm install
npm run dev
```

Set `GEMINI_API_KEY` to turn the AI on (`GEMINI_API_KEY_SPARE` is used only if the first key is rejected), and `npm run check:ai` to test how it reads ideas.

## Known limits

- One dataset and one set of patterns, so a second run is easier than the first.
- The data is synthetic. Planted patterns are what guarantee a fair way past the wall.
- Each idea changes one thing at a time.

Built for LARPATHON on 22 December 2026.
