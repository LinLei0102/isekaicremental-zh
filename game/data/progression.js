'use strict';

/* Progression: which game systems are revealed when. PLACEHOLDER CONTENT: reorder freely.

   Each feature stays hidden (its tabs, buttons and Codex sections) until its unlock condition is
   met; then it's announced in the log and its dialogue (content/dialogues.txt) plays. Once unlocked
   it stays unlocked.

   Conditions (used here and by quest / blessing `unlock` fields). Every field given must hold:
     quests: [ids]                  all of these quests cleared
     questsCleared: n               at least n different quests cleared...
       from: [ids]                  ...counting only these quests (e.g. "any 2 of these 3")
     objectives: [ids]              all of these side objectives completed
     objectivesDone: n              at least n side objectives completed
     feature: id                    another feature already unlocked

   Fields: name, desc (shown when it unlocks), unlock, dialogue (optional dialogue id; the feature
   only shows up once that dialogue has been seen, so it never appears unexplained). */

const FEATURES = {
  questBoard: {
    name: 'Quest board', desc: 'Pick which quest your next run is.',
    unlock: { questsCleared: 1 },
  },
  blessings: {
    name: 'Blessings', desc: 'Spend Favor on permanent perks.',
    unlock: { questsCleared: 1 },
  },
  // Sewers + any 2 of the other three. Side objectives only show up once its dialogue has played.
  objectives: {
    name: 'Side objectives', desc: 'Optional goals inside quests, with extra rewards. They can add new actions to quests you already know.',
    unlock: { questsCleared: 3 },
    dialogue: 'objectives_intro',
  },
  // Clearing all five act 1 side objectives (a fixed list, so later acts don't lock them again).
  // Challenges are only offered on quests you've cleared at least once.
  challenges: {
    name: 'Challenges', desc: 'Harder versions of quests you have cleared, with modifiers that pay Favor the first time.',
    unlock: { objectives: ['sewer_lab', 'rats_no_rest', 'desk_decaf', 'exam_fast', 'goblins_no_rest'] },
    dialogue: 'challenges_intro',
  },
};
