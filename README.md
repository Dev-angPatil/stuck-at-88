# Stuck at 0.88

**Play it: https://stuck-at-88.vercel.app**

A playable game about a real problem: on Kaggle, 0.50 to 0.88 takes an afternoon, and 0.88 to 0.91 takes forever.

You have 48 in-game hours to reach the top 5 of a competition that predicts which food orders arrive late. The obvious moves shoot you to 0.88 and then stop working. From there you can:

- **Study its mistakes.** Plot the model's errors by any column, or two columns against each other, and click a group to read its orders.
- **Tune the model.** Set the learning rate, depth, trees and more yourself, and watch the training and validation curves split.
- **Ask the forum.** Try 18 suggestions people really make, from pseudo-labelling to blending a neural net. Some help, some hurt.
- **Type your own idea** in plain words, then call how much it will help. Your call runs it. Call it right and you get an hour back.

**The twist:** the wall isn't scripted. Real models train in your browser, and tuning them harder really doesn't get you past it. Looking at their mistakes does.

When an idea makes the model worse, you fall to the score it really got and your last best model holds the rope. The private leaderboard at the end has no rope.

## How scoring works

- Your score is AUC on 900 hidden orders, where 0.5 is guessing. That's the public leaderboard, and your best model so far is the one that counts.
- At the end, your best model is scored once on 2,100 other hidden orders. That's the private leaderboard, and it alone decides whether you made the top 5 at 0.91.
- An idea costs 3 hours, new settings cost 2 and a hint costs 2. Calling an idea's effect right gives you an hour back. Ideas you've already tried, or that can't be trained, cost nothing.

## What is real

- **The training.** Logistic regression, gradient-boosted trees, a random forest and a small neural network are written from scratch in TypeScript and train in a web worker in your browser (`lib/model.ts`).
- **The scores.** Every score is the AUC on held-out orders. The public and private leaderboards are different held-out orders, so overfitting costs you at the end. Each run also gets 3-fold cross-validation, which is the honest number to watch.
- **The wall.** Three patterns are planted in the data (`lib/data.ts`) in forms that trees can't easily find by themselves. Nothing caps your score. See "How the puzzle is checked" below.
- **The code.** The Python shown for each experiment is the same idea in pandas and LightGBM. The game itself runs its TypeScript version.

The other 1,846 teams are simulated. Your rank comes from a fixed table in `lib/game.ts`.

## How the puzzle is checked

- `npm run check:plateau` trains the easy moves and every mix of the three patterns, to show that the easy moves stall and all three together clear 0.91.
- `npm run check:ideas` trains every forum suggestion and prints its public, private and cross-validation scores.
- `npm run check:reader` and `npm run check:ai` give the keyword matcher and the real AI ideas in the words people use, and check the experiment each one picks.

## What the AI does

It translates an idea in plain words into one experiment from a checked set of 23: new columns, model blends, encodings, settings and data cleaning (`lib/ops.ts`). It also gets the model's current settings, so "make the trees shallower" has something to start from. Ideas that are too vague get a question back and cost no hours.

It never sees or sets a score, and it isn't told that anything is hidden. Its instructions do include rules for translating ideas about weekdays, busy riders and unrealistic promised times, which are the three planted patterns, so that a player who spots one gets the right experiment however they phrase it. It is told to build only what the player described and never to hint at a better idea (`lib/reader.ts`).

The models are Gemini 3.5 Flash-Lite and Gemini 3.1 Flash-Lite, both on the free tier. The first one reads each idea. If it fails or takes over three seconds, the second is asked too and the first good answer wins. If neither answers, a keyword matcher takes over and the game says so on screen.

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
