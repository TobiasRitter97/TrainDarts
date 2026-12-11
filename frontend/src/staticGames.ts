// Statische Kopie der Spieledefinitionen vom Backend (GameDefinitions,
// Phase 9 abgeschlossen, 10 Spiele - siehe docs/SPEC.md). Dient NUR als
// Fallback, wenn das Board (Pi) nicht erreichbar ist, damit Game Hub
// und Setup-Screen trotzdem vollstaendig durchsuchbar/anklickbar sind
// (Tobias-Feedback 09.09.2026: komplette Oberflaeche ohne Pi-Verbindung
// ansehen koennen). Tatsaechliches Spielen (Match starten, Wuerfe)
// braucht weiterhin die echte Board-Verbindung. Bei Aenderungen an den
// Spieldefinitionen im Backend muss diese Datei manuell nachgezogen
// werden (per GET /api/games vom laufenden Backend).
import { GameDefinition } from "./api";

export const STATIC_GAMES = [
  {
    "id": "170",
    "name": "170",
    "description": "Compact X01 training variant: from 170 down to exactly 0.",
    "category": "CHECKOUT",
    "icon": "🎯",
    "engineFamily": "x01",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "legs",
      "sets",
      "endless"
    ],
    "settingsSchema": [
      {
        "key": "checkoutMode",
        "label": "Checkout",
        "type": "select",
        "options": [
          {
            "value": "double_out",
            "label": "Double Out"
          },
          {
            "value": "master_out",
            "label": "Master Out"
          },
          {
            "value": "straight_out",
            "label": "Straight Out"
          }
        ],
        "default": "double_out"
      },
      {
        "key": "matchMode",
        "label": "Match Mode",
        "type": "select",
        "options": [
          {
            "value": "1_leg",
            "label": "1 Leg"
          },
          {
            "value": "bo3",
            "label": "Best of 3 Legs"
          },
          {
            "value": "bo5",
            "label": "Best of 5 Legs"
          },
          {
            "value": "bo7",
            "label": "Best of 7 Legs"
          },
          {
            "value": "custom",
            "label": "First to X Legs"
          },
          {
            "value": "endless",
            "label": "Endless"
          }
        ],
        "default": "bo3"
      },
      {
        "key": "customLegsToWin",
        "label": "Legs to Win (X)",
        "type": "number",
        "default": 3,
        "min": 1,
        "max": 20,
        "showIf": {
          "key": "matchMode",
          "equals": "custom"
        }
      },
      {
        "key": "setsEnabled",
        "label": "Enable Sets",
        "type": "toggle",
        "default": false
      },
      {
        "key": "legsPerSet",
        "label": "Legs per Set",
        "type": "number",
        "default": 3,
        "min": 1,
        "max": 9,
        "showIf": {
          "key": "setsEnabled",
          "equals": true
        }
      },
      {
        "key": "setsToWin",
        "label": "Sets to Win",
        "type": "number",
        "default": 2,
        "min": 1,
        "max": 9,
        "showIf": {
          "key": "setsEnabled",
          "equals": true
        }
      }
    ]
  },
  {
    "id": "bobs27",
    "name": "Bob's 27",
    "description": "Doubles training: D1 to D20, then Bull.",
    "category": "DOUBLES",
    "icon": "🎯",
    "engineFamily": "target_progression",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "runs",
      "endless"
    ],
    "targets": [
      "D1",
      "D2",
      "D3",
      "D4",
      "D5",
      "D6",
      "D7",
      "D8",
      "D9",
      "D10",
      "D11",
      "D12",
      "D13",
      "D14",
      "D15",
      "D16",
      "D17",
      "D18",
      "D19",
      "D20",
      "BULL"
    ],
    "settingsSchema": [
      {
        "key": "mode",
        "label": "Mode",
        "type": "select",
        "options": [
          {
            "value": "single",
            "label": "Single Run"
          },
          {
            "value": "bo3",
            "label": "Best of 3 Runs"
          },
          {
            "value": "bo5",
            "label": "Best of 5 Runs"
          },
          {
            "value": "endless",
            "label": "Endless"
          }
        ],
        "default": "single"
      }
    ]
  },
  {
    "id": "random_checkout",
    "name": "Random Checkout",
    "description": "Random checkout per task, the same for all players.",
    "category": "CHECKOUT",
    "icon": "🎲",
    "engineFamily": "random_checkout",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "count",
      "endless"
    ],
    "settingsSchema": [
      {
        "key": "minCheckout",
        "label": "Minimum Checkout",
        "type": "number",
        "default": 40,
        "min": 2,
        "max": 170
      },
      {
        "key": "maxCheckout",
        "label": "Maximum Checkout",
        "type": "number",
        "default": 120,
        "min": 2,
        "max": 170
      },
      {
        "key": "endless",
        "label": "Endless",
        "type": "toggle",
        "default": false
      },
      {
        "key": "numberOfCheckouts",
        "label": "Number of Checkouts",
        "type": "number",
        "default": 20,
        "min": 1,
        "max": 200,
        "showIf": {
          "key": "endless",
          "equals": false
        }
      },
      {
        "key": "dartsPerCheckout",
        "label": "Darts per Checkout",
        "type": "select",
        "options": [
          {
            "value": 3,
            "label": "3"
          },
          {
            "value": 6,
            "label": "6"
          },
          {
            "value": 9,
            "label": "9"
          },
          {
            "value": 12,
            "label": "12"
          }
        ],
        "default": 6
      }
    ]
  },
  {
    "id": "121",
    "name": "121",
    "description": "Classic 121 checkout training with Safehouse.",
    "category": "CHECKOUT",
    "icon": "🔢",
    "engineFamily": "checkout_range",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "targets",
      "until_max",
      "endless"
    ],
    "settingsSchema": [
      {
        "key": "startLevel",
        "label": "Starting Checkout",
        "type": "number",
        "default": 121,
        "min": 2,
        "max": 170,
        "hint": "Checkout value each player starts at."
      },
      {
        "key": "maxLevel",
        "label": "Maximum",
        "type": "number",
        "default": 170,
        "min": 2,
        "max": 170,
        "hint": "Highest reachable checkout value. With Game Length \"Until 170\" this is also the game's target."
      },
      {
        "key": "safehouseMode",
        "label": "Safehouse",
        "type": "select",
        "options": [
          {
            "value": "standard",
            "label": "Standard",
            "hint": "A failed attempt (all your darts used without checking out) drops back to the last multiple of 10 (e.g. from 127 to 120)."
          },
          {
            "value": "off",
            "label": "Off",
            "hint": "No fallback on a failed attempt - the value only drops by the configured amount (Decrease on Miss)."
          },
          {
            "value": "easy",
            "label": "Easy",
            "hint": "A failed attempt drops back to the last multiple of 5 (e.g. from 127 to 125) - milder than Standard."
          }
        ],
        "default": "standard"
      },
      {
        "key": "checkoutMode",
        "label": "Checkout",
        "type": "select",
        "options": [
          {
            "value": "double_out",
            "label": "Double Out",
            "hint": "Only a double or bullseye ends the attempt."
          },
          {
            "value": "master_out",
            "label": "Master Out",
            "hint": "A double, a triple, or bullseye ends the attempt."
          },
          {
            "value": "straight_out",
            "label": "Straight Out",
            "hint": "Any throw can end the attempt, even a single field."
          }
        ],
        "default": "double_out"
      },
      {
        "key": "gameLengthMode",
        "label": "Game Length",
        "type": "select",
        "options": [
          {
            "value": "targets_10",
            "label": "10 Targets",
            "hint": "The game ends after 10 checkout attempts."
          },
          {
            "value": "targets_20",
            "label": "20 Targets",
            "hint": "The game ends after 20 checkout attempts."
          },
          {
            "value": "targets_30",
            "label": "30 Targets",
            "hint": "The game ends after 30 checkout attempts."
          },
          {
            "value": "custom",
            "label": "Custom",
            "hint": "Set the number of attempts yourself (see \"Number of Targets\" below)."
          },
          {
            "value": "endless",
            "label": "Endless",
            "hint": "The game never ends on its own - you end it manually."
          },
          {
            "value": "until_max",
            "label": "Until 170",
            "hint": "The game ends automatically once a player reaches the maximum value."
          }
        ],
        "default": "targets_20"
      },
      {
        "key": "customTargets",
        "label": "Number of Targets (Custom)",
        "type": "number",
        "default": 20,
        "min": 1,
        "max": 100,
        "showIf": {
          "key": "gameLengthMode",
          "equals": "custom"
        }
      },
      {
        "key": "dartsPerCheckout",
        "label": "Darts per Checkout",
        "type": "select",
        "options": [
          {
            "value": 3,
            "label": "3"
          },
          {
            "value": 6,
            "label": "6"
          },
          {
            "value": 9,
            "label": "9"
          },
          {
            "value": 12,
            "label": "12"
          }
        ],
        "default": 9,
        "hint": "How many of your own darts (split across multiple 3-dart visits, alternating with the other players) you get in total for one attempt before it counts as failed."
      }
    ]
  },
  {
    "id": "bobs27_easy",
    "name": "Bob's 27 Easy",
    "description": "Shortened doubles training: every second double, then Bull.",
    "category": "DOUBLES",
    "icon": "🎯",
    "engineFamily": "target_progression",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "runs",
      "endless"
    ],
    "targets": [
      "D2",
      "D4",
      "D6",
      "D8",
      "D10",
      "D12",
      "D14",
      "D16",
      "D18",
      "D20",
      "BULL"
    ],
    "settingsSchema": [
      {
        "key": "mode",
        "label": "Mode",
        "type": "select",
        "options": [
          {
            "value": "single",
            "label": "Single Run"
          },
          {
            "value": "bo3",
            "label": "Best of 3 Runs"
          },
          {
            "value": "bo5",
            "label": "Best of 5 Runs"
          },
          {
            "value": "endless",
            "label": "Endless"
          }
        ],
        "default": "single"
      }
    ]
  },
  {
    "id": "catch40_easy",
    "name": "Catch 40 Easy",
    "description": "Catch training: 41 to 81, up to 6 darts per number.",
    "category": "CHECKOUT",
    "icon": "🎯",
    "engineFamily": "catch",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "targets",
      "custom"
    ],
    "catchRange": [
      41,
      81
    ],
    "settingsSchema": [
      {
        "key": "gameLengthMode",
        "label": "Game Length",
        "type": "select",
        "options": [
          {
            "value": "full",
            "label": "Full Run"
          },
          {
            "value": "custom",
            "label": "Custom"
          }
        ],
        "default": "full"
      },
      {
        "key": "customTargets",
        "label": "Number of Targets (Custom)",
        "type": "number",
        "default": 20,
        "min": 1,
        "max": 100,
        "showIf": {
          "key": "gameLengthMode",
          "equals": "custom"
        }
      },
      {
        "key": "shuffle",
        "label": "Shuffle",
        "type": "toggle",
        "default": false
      }
    ]
  },
  {
    "id": "catch40",
    "name": "Catch 40",
    "description": "Catch training: 61 to 100, up to 6 darts per number.",
    "category": "CHECKOUT",
    "icon": "🎯",
    "engineFamily": "catch",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "targets",
      "custom"
    ],
    "catchRange": [
      61,
      100
    ],
    "settingsSchema": [
      {
        "key": "gameLengthMode",
        "label": "Game Length",
        "type": "select",
        "options": [
          {
            "value": "full",
            "label": "Full Run"
          },
          {
            "value": "custom",
            "label": "Custom"
          }
        ],
        "default": "full"
      },
      {
        "key": "customTargets",
        "label": "Number of Targets (Custom)",
        "type": "number",
        "default": 20,
        "min": 1,
        "max": 100,
        "showIf": {
          "key": "gameLengthMode",
          "equals": "custom"
        }
      },
      {
        "key": "shuffle",
        "label": "Shuffle",
        "type": "toggle",
        "default": false
      }
    ]
  },
  {
    "id": "60plusminus",
    "name": "60 +/-",
    "description": "Start at 60: +10 on checkout, -1 on a failed attempt.",
    "category": "CHECKOUT",
    "icon": "📈",
    "engineFamily": "checkout_range",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "rounds",
      "custom",
      "endless"
    ],
    "dartsPerCheckout": 3,
    "settingsSchema": [
      {
        "key": "startLevel",
        "label": "Start Value",
        "type": "number",
        "default": 60,
        "min": 2,
        "max": 170
      },
      {
        "key": "onSuccessDelta",
        "label": "Increase on Checkout",
        "type": "number",
        "default": 10,
        "min": 1,
        "max": 50
      },
      {
        "key": "onFailDelta",
        "label": "Decrease on Miss",
        "type": "number",
        "default": -1,
        "min": -20,
        "max": 0
      },
      {
        "key": "gameLengthMode",
        "label": "Game Length",
        "type": "select",
        "options": [
          {
            "value": "targets_10",
            "label": "10 Rounds"
          },
          {
            "value": "targets_20",
            "label": "20 Rounds"
          },
          {
            "value": "targets_30",
            "label": "30 Rounds"
          },
          {
            "value": "custom",
            "label": "Custom"
          },
          {
            "value": "endless",
            "label": "Endless"
          }
        ],
        "default": "targets_20"
      },
      {
        "key": "customTargets",
        "label": "Number of Rounds (Custom)",
        "type": "number",
        "default": 20,
        "min": 1,
        "max": 200,
        "showIf": {
          "key": "gameLengthMode",
          "equals": "custom"
        }
      }
    ]
  },
  {
    "id": "around_the_world",
    "name": "Around the World",
    "description": "Each player has their own number list (1-20, optional Bull) - first to finish wins.",
    "category": "ACCURACY",
    "icon": "🌍",
    "engineFamily": "accuracy_progression",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "race"
    ],
    "settingsSchema": [
      {
        "key": "segmentMode",
        "label": "Segment Mode",
        "type": "select",
        "options": [
          {
            "value": "single",
            "label": "Single"
          },
          {
            "value": "double",
            "label": "Double"
          },
          {
            "value": "triple",
            "label": "Triple"
          },
          {
            "value": "all",
            "label": "All"
          }
        ],
        "default": "single"
      },
      {
        "key": "requiredHits",
        "label": "Required Hits",
        "type": "select",
        "options": [
          {
            "value": 1,
            "label": "1 Hit"
          },
          {
            "value": 2,
            "label": "2 Hits"
          },
          {
            "value": 3,
            "label": "3 Hits"
          }
        ],
        "default": 1
      },
      {
        "key": "targetChangeMode",
        "label": "Target Change",
        "type": "select",
        "options": [
          {
            "value": "per_visit",
            "label": "Visit",
            "hint": "All 3 darts of a visit are always thrown at the same number. The number then changes - whether or not the required hit count was reached."
          },
          {
            "value": "per_dart",
            "label": "Dart",
            "hint": "You keep throwing at the same number - even across multiple visits - until the required hit count is reached. Only then does the number change, if necessary mid-visit."
          }
        ],
        "default": "per_visit",
        "showIf": {
          "key": "requiredHits",
          "equals": [2, 3]
        }
      },
      {
        "key": "includeBull",
        "label": "Include Bull",
        "type": "toggle",
        "default": false
      }
    ]
  },
  {
    "id": "jdc",
    "name": "JDC Challenge",
    "description": "Shanghai 10-15 – Doubles 1-20+Bull – Shanghai 15-20 (established JDC rules).",
    "category": "ACCURACY",
    "icon": "🏆",
    "engineFamily": "jdc",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "runs",
      "custom",
      "endless"
    ],
    "settingsSchema": [
      {
        "key": "mode",
        "label": "Game Length",
        "type": "select",
        "options": [
          {
            "value": "single",
            "label": "1 Run"
          },
          {
            "value": "bo3",
            "label": "Best of 3 Runs"
          },
          {
            "value": "custom",
            "label": "Custom Runs"
          },
          {
            "value": "endless",
            "label": "Endless Practice"
          }
        ],
        "default": "single"
      },
      {
        "key": "customRuns",
        "label": "Number of Runs (Custom)",
        "type": "number",
        "default": 3,
        "min": 1,
        "max": 20,
        "showIf": {
          "key": "mode",
          "equals": "custom"
        }
      }
    ]
  },
  {
    "id": "grouping_championship",
    "name": "Grouping Championship",
    "description": "Pure precision training: 20 rounds of T20, measuring the distance between your 3 darts.",
    "category": "ACCURACY",
    "icon": "📏",
    "engineFamily": "grouping",
    "playerRange": [
      1,
      4
    ],
    "implemented": false,
    "durationModes": [
      "rounds"
    ],
    "settingsSchema": []
  },
  {
    "id": "random_segment",
    "name": "Random Segment Training",
    "description": "Hit the randomly drawn segment. Every player gets the same sequence.",
    "category": "ACCURACY",
    "icon": "🎲",
    "engineFamily": "random_segment",
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "targets"
    ],
    "settingsSchema": [
      {
        "key": "targetMode",
        "label": "Target Mode",
        "type": "select",
        "options": [
          {
            "value": "random",
            "label": "Random",
            "hint": "A new random segment is drawn for every target."
          },
          {
            "value": "fixed",
            "label": "Fixed",
            "hint": "Throw a set number of darts at one segment you choose - every dart counts as hit or miss."
          }
        ],
        "default": "random"
      },
      {
        "key": "fixedNumber",
        "label": "Number",
        "type": "select",
        "showIf": { "key": "targetMode", "equals": "fixed" },
        "options": [
          { "value": 1, "label": "1" },
          { "value": 2, "label": "2" },
          { "value": 3, "label": "3" },
          { "value": 4, "label": "4" },
          { "value": 5, "label": "5" },
          { "value": 6, "label": "6" },
          { "value": 7, "label": "7" },
          { "value": 8, "label": "8" },
          { "value": 9, "label": "9" },
          { "value": 10, "label": "10" },
          { "value": 11, "label": "11" },
          { "value": 12, "label": "12" },
          { "value": 13, "label": "13" },
          { "value": 14, "label": "14" },
          { "value": 15, "label": "15" },
          { "value": 16, "label": "16" },
          { "value": 17, "label": "17" },
          { "value": 18, "label": "18" },
          { "value": 19, "label": "19" },
          { "value": 20, "label": "20" },
          { "value": 25, "label": "Bull" }
        ],
        "default": 20
      },
      {
        "key": "fixedRing",
        "label": "Field",
        "type": "select",
        "showIf": { "key": "targetMode", "equals": "fixed" },
        "options": [
          { "value": "single", "label": "Single", "hint": "Only the single field counts - large and small single both count. At Bull: the outer bull (25)." },
          { "value": "double", "label": "Double", "hint": "Only the double counts. At Bull: the bullseye (50)." },
          { "value": "triple", "label": "Triple", "hint": "Only the triple counts. Bull has no triple - there the whole bull counts." },
          { "value": "segment", "label": "Whole Segment", "hint": "Every hit in the segment counts - single, double or triple. At Bull: 25 and bullseye." }
        ],
        "default": "triple"
      },
      {
        "key": "fixedDarts",
        "label": "Darts",
        "type": "number",
        "default": 30,
        "min": 3,
        "max": 99,
        "showIf": { "key": "targetMode", "equals": "fixed" },
        "hint": "How many darts you throw at the segment. Any number from 3 to 99."
      },
      {
        "key": "numberOfTargets",
        "showIf": { "key": "targetMode", "equals": "random" },
        "label": "Number of Targets",
        "type": "select",
        "options": [
          {
            "value": 10,
            "label": "10"
          },
          {
            "value": 20,
            "label": "20"
          },
          {
            "value": 30,
            "label": "30"
          },
          {
            "value": 50,
            "label": "50"
          }
        ],
        "default": 20,
        "hint": "How many targets are drawn for this match. Every player plays the same sequence."
      },
      {
        "key": "dartsPerTarget",
        "showIf": { "key": "targetMode", "equals": "random" },
        "label": "Darts per Target",
        "type": "select",
        "options": [
          {
            "value": 1,
            "label": "1 dart",
            "hint": "One dart per target - hit or miss, then the next target is drawn."
          },
          {
            "value": 3,
            "label": "3 darts",
            "hint": "Up to three darts per target. A hit ends the target immediately, remaining darts are forfeited. The budget belongs to the target, so it can carry over into your next visit."
          },
          {
            "value": 0,
            "label": "Until hit",
            "hint": "No limit - the target stays open until you hit it, across as many visits as it takes. Visits still rotate normally after 3 darts."
          }
        ],
        "default": 3
      },
      {
        "key": "targetPool",
        "showIf": { "key": "targetMode", "equals": "random" },
        "label": "Target Pool",
        "type": "multiselect",
        "options": [
          {
            "value": "large_single",
            "label": "Large Singles"
          },
          {
            "value": "small_single",
            "label": "Small Singles"
          },
          {
            "value": "double",
            "label": "Doubles"
          },
          {
            "value": "triple",
            "label": "Triples"
          },
          {
            "value": "bull",
            "label": "Bull"
          }
        ],
        "default": [
          "large_single",
          "double",
          "triple"
        ],
        "hint": "Which segments can be drawn. Large Singles are the outer ring between triple and double, Small Singles the inner ring between bull and triple. At least one group stays active."
      }
    ]
  },
  {
    "id": "pressure501",
    "name": "Pressure 501",
    "description": "501 against a ghost pace. Finish within your dart limit to score points.",
    "category": "CHECKOUT",
    "icon": "\u23f1",
    "engineFamily": "x01",
    "startingScore": 501,
    "pressureMode": true,
    "playerRange": [
      1,
      4
    ],
    "implemented": true,
    "durationModes": [
      "legs"
    ],
    "settingsSchema": [
      {
        "key": "level",
        "label": "Level",
        "type": "select",
        "options": [
          { "value": "beginner_plus", "label": "Beginner+ \u00b7 42 darts \u00b7 \u2300 36" },
          { "value": "beginner", "label": "Beginner \u00b7 36 darts \u00b7 \u2300 42" },
          { "value": "easy", "label": "Easy \u00b7 30 darts \u00b7 \u2300 50" },
          { "value": "medium", "label": "Medium \u00b7 27 darts \u00b7 \u2300 56" },
          { "value": "hard", "label": "Hard \u00b7 24 darts \u00b7 \u2300 63" },
          { "value": "expert", "label": "Expert \u00b7 21 darts \u00b7 \u2300 72" },
          { "value": "pro", "label": "Pro \u00b7 18 darts \u00b7 \u2300 84" },
          { "value": "elite", "label": "Elite \u00b7 15 darts \u00b7 \u2300 100" },
          { "value": "custom", "label": "Custom dart count" }
        ],
        "default": "beginner",
        "hint": "Your dart limit for one leg. Finish faster than the limit to score more points."
      },
      {
        "key": "customDarts",
        "label": "Custom dart count",
        "type": "number",
        "default": 36,
        "min": 9,
        "max": 60,
        "showIf": { "key": "level", "equals": "custom" },
        "computedHint": "pressureTargetAverage"
      },
      {
        "key": "gameMode",
        "label": "Game Mode",
        "type": "select",
        "options": [
          { "value": "training", "label": "Training Mode", "hint": "Play on after missing the target." },
          { "value": "strict", "label": "Strict / Challenge Mode", "hint": "The leg ends immediately when the dart limit is reached." }
        ],
        "default": "training"
      },
      {
        "key": "checkoutMode",
        "label": "Out mode",
        "type": "select",
        "options": [
          { "value": "double_out", "label": "Double Out", "hint": "Only a double or the bullseye finishes the leg." },
          { "value": "master_out", "label": "Master Out", "hint": "A double, a triple or the bullseye finishes the leg." }
        ],
        "default": "double_out"
      },
      {
        "key": "numberOfLegs",
        "label": "Legs",
        "type": "number",
        "default": 1,
        "min": 1,
        "max": 20,
        "hint": "How many legs the match lasts. Any number from 1 to 20."
      }
    ]
  },
  {
    "id": "hog",
    "name": "Hog",
    "description": "Doubles under pressure: hit the same double twice in one visit to move on. D1 to D20, then two bulls.",
    "category": "DOUBLES",
    "icon": "🔥",
    "engineFamily": "doubles_drill",
    "drillVariant": "hog",
    "playerRange": [1, 4],
    "implemented": true,
    "durationModes": ["visits"],
    "settingsSchema": [
      {
        "key": "requiredHits",
        "label": "Hits per visit",
        "type": "select",
        "options": [
          { "value": 1, "label": "1 (easy)", "hint": "One hit on the double is enough to move on." },
          { "value": 2, "label": "2 (standard)", "hint": "Paul Nicholson's rule: two darts in the same double in one visit." },
          { "value": 3, "label": "3 (hard)", "hint": "All three darts in the double." }
        ],
        "default": 2
      },
      {
        "key": "visitLimit",
        "label": "Visits",
        "type": "select",
        "options": [
          { "value": 10, "label": "10" },
          { "value": 20, "label": "20" },
          { "value": 30, "label": "30" },
          { "value": 0, "label": "Until done", "hint": "No visit limit - play until every double is done." }
        ],
        "default": 20,
        "hint": "How many visits each player gets. Score = doubles done; on a tie, fewer darts win."
      }
    ]
  },
  {
    "id": "double_race",
    "name": "One Dart Double Race",
    "description": "One dart at each of the three open doubles. Hits are crossed off - pressure on every dart.",
    "category": "DOUBLES",
    "icon": "⚡",
    "engineFamily": "doubles_drill",
    "drillVariant": "double_race",
    "playerRange": [1, 4],
    "implemented": true,
    "durationModes": ["visits"],
    "settingsSchema": [
      {
        "key": "visitLimit",
        "label": "Visits",
        "type": "select",
        "options": [
          { "value": 10, "label": "10" },
          { "value": 20, "label": "20" },
          { "value": 30, "label": "30" },
          { "value": 0, "label": "Until done", "hint": "No visit limit - play until every double is done." }
        ],
        "default": 0,
        "hint": "How many visits each player gets. Score = doubles done; on a tie, fewer darts win."
      }
    ]
  },
  {
    "id": "frustration",
    "name": "Frustration",
    "description": "Score 60+ with your first two darts to earn a shot at the double. Scoring and doubles in one game.",
    "category": "DOUBLES",
    "icon": "🔥",
    "engineFamily": "doubles_drill",
    "drillVariant": "frustration",
    "playerRange": [1, 4],
    "implemented": true,
    "durationModes": ["visits"],
    "settingsSchema": [
      {
        "key": "penalty",
        "label": "Penalty without 60+",
        "type": "select",
        "options": [
          { "value": "none", "label": "None", "hint": "No 60+ just means no shot at the double this visit." },
          { "value": "back_one", "label": "Back one double", "hint": "No 60+ also sends you back one double." },
          { "value": "reset", "label": "Back to D1", "hint": "No 60+ sends you all the way back to D1 - the hardest rank." }
        ],
        "default": "none"
      },
      {
        "key": "visitLimit",
        "label": "Visits",
        "type": "select",
        "options": [
          { "value": 10, "label": "10" },
          { "value": 20, "label": "20" },
          { "value": 30, "label": "30" },
          { "value": 0, "label": "Until done", "hint": "No visit limit - play until every double is done." }
        ],
        "default": 20,
        "hint": "How many visits each player gets. Score = doubles done; on a tie, fewer darts win."
      }
    ]
  },
  {
    "id": "checkout_block",
    "name": "Checkout Block",
    "description": "Michael van Gerwen's routine: check out every number of a block (e.g. 51-60). 7 of 10 move you up a block.",
    "category": "CHECKOUT",
    "icon": "🧱",
    "engineFamily": "checkout_block",
    "playerRange": [1, 4],
    "implemented": true,
    "durationModes": ["blocks"],
    "settingsSchema": [
      {
        "key": "startBlock",
        "label": "Start block",
        "type": "select",
        "options": [
          { "value": 41, "label": "41–50" },
          { "value": 51, "label": "51–60" },
          { "value": 61, "label": "61–70" },
          { "value": 71, "label": "71–80" },
          { "value": 81, "label": "81–90" },
          { "value": 91, "label": "91–100" },
          { "value": 101, "label": "101–110" }
        ],
        "default": 51,
        "hint": "Pass a block with at least 7 of 10 checkouts to move up 10. Otherwise you repeat the block."
      },
      {
        "key": "dartsPerCheckout",
        "label": "Darts per number",
        "type": "select",
        "options": [
          { "value": 3, "label": "3 darts", "hint": "One visit per number - the strict pro version." },
          { "value": 6, "label": "6 darts", "hint": "Two visits per number." },
          { "value": 9, "label": "9 darts", "hint": "Three visits per number - good to start with." }
        ],
        "default": 6
      },
      {
        "key": "numberOfBlocks",
        "label": "Blocks",
        "type": "number",
        "default": 3,
        "min": 1,
        "max": 10,
        "hint": "How many blocks of 10 numbers you play."
      }
    ]
  },
  {
    "id": "all_checkouts",
    "name": "All Checkouts Challenge",
    "description": "Check out every possible finish from the smallest to the largest - one shared round, up to 3 darts per visit.",
    "category": "CHECKOUT",
    "icon": "🏁",
    "engineFamily": "all_checkouts",
    "playerRange": [1, 4],
    "implemented": true,
    "durationModes": ["full"],
    "supportsSaving": true,
    "settingsSchema": [
      {
        "key": "checkoutMode",
        "label": "Checkout",
        "type": "select",
        "options": [
          { "value": "straight_out", "label": "Single Out", "hint": "2 to 180" },
          { "value": "master_out", "label": "Master Out", "hint": "2 to 180" },
          { "value": "double_out", "label": "Double Out", "hint": "2 to 170" }
        ],
        "default": "double_out",
        "hint": "Only numbers that can be checked out with 3 darts are played (no bogey numbers). Every visit starts at the current number; the round stays until someone checks it."
      },
      {
        "key": "startValue",
        "label": "Start at",
        "type": "number",
        "default": 2,
        "min": 2,
        "max": 180,
        "hint": "Normally 2. Pick a higher number to carry on after a lost game - the game starts at the next possible checkout."
      }
    ]
  }
] as unknown as GameDefinition[];
