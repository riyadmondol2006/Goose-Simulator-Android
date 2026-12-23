# Endings (30)

Two designers each brainstormed 40 candidate endings independently.
These 30 were picked for:
- variety of play styles: loud, sneaky, kind, speedy, completionist
- being reachable in a normal session
- cheap, reliable detection
- staging the game can actually show

## How endings work

- **The day ends** at 22:00 (about 17 minutes of play), or when the player chooses **Go to sleep** in the **nest**.
  - The nest is a hay ring near the village pond.
  - It is available once 300 seconds of play have passed.
  - Standing in it shows a "Sleep" button: E or tapping GRAB with an empty beak, or tapping the button.
- **Day-end endings:**
  - At day-end the game picks one ending for how the day went.
  - It takes the first eligible ending in the priority order below, preferring endings the player hasn't seen yet.
  - Other eligible endings are teased on the results screen as "You were close to: ???" with their hint.
- **Instant endings:**
  - These trigger the moment their condition comes true, and are collected right away.
  - The game then offers **Watch ending** (ends the run) or **Keep playing**.
  - Each instant ending triggers at most once per run.
  - Unless marked otherwise, instant endings need at least 120 s of play, so none fire by accident in the first minutes.
- **Completion endings:** finishing all 37 pranks offers the finale right away. District completions are instant endings.
- **The gallery:**
  - Collected endings are saved in local storage and shown in the Endings gallery (main menu and pause menu) as N/30.
  - Locked cards show "???" and the gallery hint.
- **The finale:** a short staged scene.
  - Letterbox bars and a camera shot.
  - People gather or pose where it makes sense.
  - The title card and an epilogue typed line by line, on a newspaper, postcard or poster overlay.
  - Then the results screen.

## Day-end endings (12), in priority order (the first eligible one wins, unseen first)

| # | Title | Trigger at day-end |
|---|---|---|
| 1 | **The Silent Treatment** *(secret)* | 0 honks all run, and 10 or more pranks done |
| 2 | **Early to Bed** | Slept in the nest before 12:00, with 10 or more pranks done |
| 3 | **Model Citizen** | 0 pranks, 0 item grabs, 0 honks within 10 m of a person, never caught, and 30 s or more spent in each of 3 or more districts |
| 4 | **The Unconfirmed Goose** | 6 or more pranks, 180 s or more spent sneaking, and caught 0 times |
| 5 | **The Untouchable** | 15 or more pranks, and caught 0 times |
| 6 | **Nest Egg** | 6 or more distinct items the goose grabbed are lying within 5 m of the nest |
| 7 | **Arch-Nemesis** | One person suffered 5 or more pranks this run (the text uses their name) |
| 8 | **Town Meeting** | 10 or more distinct people were victims of a prank this run |
| 9 | **Chain Reaction** | Best prank chain of 5 or more |
| 10 | **Noise Complaint** | 80 or more honks, including 20 or more long ones, and 4 or more pranks |
| 11 | **The Grand Tour** | In each of the 6 districts: 1 or more pranks done and 45 s or more spent |
| 12 | **Just Another Day** | Fallback: any other day-end (1 or more pranks, or simply the clock running out) |

## Instant endings (11)

| # | Title | Trigger |
|---|---|---|
| 13 | **Zoo Exhibit** | Caught for the 10th time this run |
| 14 | **The Parade** | 4 or more people chasing the goose at the same moment |
| 15 | **Rooster Retired** | Before 6:30 AM, every sleeping house on Maple Street has been woken by a honk. Allowed early (no 120 s rule). |
| 16 | **Promoted** | Fake Police Goose is done. Wearing the police hat, the goose stands still (speed under 0.3) for 5 s within 4 m of the officer, who can see it and still has his own cap on. |
| 17 | **Under Arrest** *(secret)* | The officer's cap has been snatched. Wearing the police hat, the goose makes a long honk within 5 m of the officer while he can see it. |
| 18 | **Safety Demonstrator** | While the fire alarm is active and wearing the police hat, put 3 or more office workers in the hands-up pose within 30 s |
| 19 | **Monument to Mischief** | Imposter Goose is done. The goose stands still on the statue plinth for 45 s in a row, while someone has seen it for 20 s or more of that time. |
| 20 | **Ring Bearer** | During the wedding ceremony, within 2 m of the altar, wearing any hat (a wardrobe hat or a worn item), stand still for 8 s with no honk since the ceremony began |
| 21 | **Uninvited Family** *(secret)* | Crash the wedding (Wedding Crasher honk) with 3 or more recruited zoo geese within 6 m |
| 22 | **Fluffy Town** | 100 m or more of toilet paper unrolled in total this run (carry distance with the roll) |
| 23 | **Mistaken Identity** | White skin. Standing still in the village pond for 30 s, with no honks, while 2 or more people within 15 m can see the goose |

## Silly (1)

| # | Title | Trigger |
|---|---|---|
| 24 | **Nap Time** *(joke)* | No player input for 180 s while not chased. Paused or hidden time doesn't count. Allowed any time. |

## Completion (6)

| # | Title | Trigger |
|---|---|---|
| 25 | **Flawless Fowl** | All 37 pranks done, caught 2 times or fewer (beats #26) |
| 26 | **Goose of the Year** | All 37 pranks done |
| 27 | **Village Legend** | All 9 Village pranks done |
| 28 | **Maple Street's Worst Neighbour** | All 8 Maple Street pranks done |
| 29 | **Park Closed for Renovation** | All 8 Fountain Park pranks done |
| 30 | **Downtown Shutdown** | All 8 Downtown pranks done |

## Texts

Each ending has its epilogue, staging and gallery hint below. Write `{Name}` for a person's label.

1. **The Silent Treatment**
   - Epilogue: "Ten pranks. Not one honk." / "The town is more frightened than ever." / "\"It's the quiet ones,\" says Grandpa Walt."
   - Staging: the goose is silhouetted against the sunset. It opens its beak, everyone nearby flinches, and it closes it again.
   - Hint: "Sometimes the loudest thing a goose can say is nothing."
2. **Early to Bed**
   - Epilogue: "Up at 4:40, done by lunch." / "The goose calls it work-life balance." / "The town calls it a short day of chaos, thankfully."
   - Staging: the goose yawns and sleeps in the nest under a bright sky. People tiptoe past.
   - Hint: "Work hard, then nap early. Before lunch, even."
3. **Model Citizen**
   - Epilogue: "The town awarded its best-behaved resident a certificate." / "The goose looked disappointed to discover it was not edible."
   - Staging: a few people stand around the goose and hearts float up. A certificate overlay shows one webbed footprint.
   - Hint: "Try giving the town absolutely nothing to complain about."
4. **The Unconfirmed Goose**
   - Epilogue: "Six complaints arrived without a reliable description." / "The official suspect is \"possibly a breeze with feet.\""
   - Staging: the camera holds on an empty hedge, then the goose quietly walks out behind a searching person.
   - Hint: "Leave evidence of mischief, but very little evidence of yourself."
5. **The Untouchable**
   - Epilogue: "Fifteen pranks. Zero arrests. One goose." / "The officer pinned a photo to his corkboard. It is a blur." / "He looks at it every night."
   - Staging: a corkboard overlay with red string and blurry goose photos, then a cut to the goose asleep.
   - Hint: "Make plenty of trouble, but never let a hand touch your feathers."
6. **Nest Egg**
   - Epilogue: "The goose has a sandwich, a shoe and a few things nobody can name." / "It cannot use any of them." / "It has never been happier."
   - Staging: a slow orbit around the nest and its loot. The goose sits proudly on top.
   - Hint: "Bring your trophies home. A goose needs a decorated nest."
7. **Arch-Nemesis**
   - Epilogue: "{Name} vs. The Goose: the rivalry continues." / "{Name} has started training at dawn." / "The goose has started sleeping in."
   - Staging: a split "VS" card. The nemesis shakes a fist and the goose preens.
   - Hint: "Pick on one person. Really commit to it."
8. **Town Meeting**
   - Epilogue: "An emergency meeting was held in the plaza." / "The motion \"Do something about the goose\" passed unanimously." / "Nobody knows what \"something\" is."
   - Staging: the pranked people gather in a half circle in the plaza, all talking. The goose honks once and they go silent.
   - Hint: "Make sure lots of different people have a story about you."
9. **Chain Reaction**
   - Epilogue: "Witnesses describe the day as \"one long scream\"." / "Investigators traced it back to a single honk." / "They are still looking for the goose."
   - Staging: a newspaper overlay lists the chained pranks while the goose crosses the background.
   - Hint: "Don't stop between pranks. Keep the chain alive."
10. **Noise Complaint**
    - Epilogue: "Town council passes Honk Ordinance 7B." / "The ordinance is 40 pages long." / "The goose ate page 12."
    - Staging: a newspaper front page spins in. Behind it, people stand with their hands over their ears.
    - Hint: "Honk. Then honk longer. Then keep honking."
11. **The Grand Tour**
    - Epilogue: "Six neighbourhoods. One goose. Zero souvenirs paid for." / "Postcards arrive at every house: \"Wish you were here. Honk.\""
    - Staging: six district postcards slide in, each stamped with a footprint.
    - Hint: "See the whole town in one day, and leave your mark everywhere."
12. **Just Another Day**
    - Epilogue: "Local goose has a perfectly normal day." / "Some sandwiches went missing. Some people screamed." / "Experts call it \"Tuesday\". It was Thursday."
    - Staging: a slow pan over the town at dusk. The goose turns around three times in the nest and plops down.
    - Hint: "Every day ends somehow. Just finish one."
13. **Zoo Exhibit**
    - Epilogue: "After the tenth arrest, the town gave up." / "The goose now has a pen, a plaque and a fan club." / "Visiting hours: 9 to 5. Honking hours: always."
    - Staging: the goose is placed in the zoo goose pen. A plaque reads "COMMON GOOSE, UNCOMMONLY RUDE" and visitors gather.
    - Hint: "Get caught. A lot. They'll find a permanent home for you."
14. **The Parade**
    - Epilogue: "The town held its first parade in years." / "It was not planned." / "The goose was the float."
    - Staging: in slow motion, confetti bursts as the goose runs ahead of its chasers.
    - Hint: "One chaser is a problem. Four is a celebration."
15. **Rooster Retired**
    - Epilogue: "The Maple Street rooster has been let go." / "\"We found someone more reliable,\" said Mrs. Higgins." / "The goose starts at 4:40 sharp."
    - Staging: sunrise over Maple Street, and angry people in pyjamas in their doorways.
    - Hint: "Wake up the whole street, not just part of it. Before 6:30."
16. **Promoted**
    - Epilogue: "The officer studied the new recruit for a long moment." / "\"Good posture. Strong voice. Sharp hat.\"" / "Sergeant Goose starts Monday."
    - Staging: the officer salutes. The goose and the officer face the same way outside the station.
    - Hint: "If you're going to wear the uniform, report for duty."
17. **Under Arrest**
    - Epilogue: "The officer put his hands up." / "Out of habit, he read himself his rights." / "The goose let him off with a warning."
    - Staging: the officer has his hands up and no cap. The goose circles him, then waddles off.
    - Hint: "An officer without his cap is just a man. A goose with one is the law."
18. **Safety Demonstrator**
    - Epilogue: "The evacuation drill received mixed feedback." / "Everyone left promptly." / "Nobody understood the goose's instructions."
    - Staging: past the goose in its police hat, the office workers stand with their hands up.
    - Hint: "Combine an urgent announcement with questionable authority."
19. **Monument to Mischief**
    - Epilogue: "The park committee voted to keep the new statue." / "It is \"bold\". It is \"modern\"." / "Every so often, it steals a sandwich."
    - Staging: a slow orbit around the motionless goose on the plinth while a person admires it.
    - Hint: "Pretending to be a statue is a prank. Committing to it is art."
20. **Ring Bearer**
    - Epilogue: "The bride looked down at the goose. The goose looked up." / "\"...Does it have the rings?\"" / "It did not. Everyone agreed it was still the best part."
    - Staging: guests in rows, the officiant beaming, and the goose at the altar.
    - Hint: "Weddings need a guest in a fine hat. Try not to crash it."
21. **Uninvited Family**
    - Epilogue: "The groom's side had geese." / "Nobody knew the groom had geese." / "The cake did not survive."
    - Staging: a frozen "wedding photo" of the shocked couple with the geese in the front row.
    - Hint: "A wedding is about family. Bring yours."
22. **Fluffy Town**
    - Epilogue: "Maple Street woke up to a gentle white blanket." / "Children built snowmen. The snowmen unrolled." / "The outhouse has filed a missing-roll report."
    - Staging: a high shot over the paper trails, with the goose in the middle.
    - Hint: "25 metres is a prank. 100 metres is a lifestyle."
23. **Mistaken Identity**
    - Epilogue: "\"What a lovely swan,\" said a passer-by." / "The goose did not correct them." / "It has been a swan ever since. It honks gracefully."
    - Staging: ripples on the pond. The goose arches its neck elegantly, then sneezes.
    - Hint: "Sit very still on the pond. Let them think you're something fancier."
24. **Nap Time**
    - Epilogue: "The goose closed its eyes. Just for a second." / "The town tiptoed past for three hours." / "It was the best day they'd had all year."
    - Staging: a "Zzz" bubble rises while people walk by on tiptoe.
    - Hint: "Even villains need a rest. Put the controller down."
25. **Flawless Fowl**
    - Epilogue: "Thirty-seven pranks. Hardly a feather out of place." / "Historians will argue over whether the goose was ever really caught," / "or whether the town was caught by the goose."
    - Staging: a black-and-white slow-motion replay, ending on a freeze-frame of the goose.
    - Hint: "Do everything, and only get caught when the prank asks for it."
26. **Goose of the Year**
    - Epilogue: "GOOSE OF THE YEAR. The vote was 0 to 1." / "The goose voted for itself." / "The trophy was stolen during the ceremony, by the winner."
    - Staging: the whole town gathers in the plaza. The goose stands alone in the middle.
    - Hint: "Do everything. Every last thing."
27. **Village Legend**
    - Epilogue: "The vendor has a new sign: \"Sandwiches. Guarded.\"" / "The old man reads his paper in a locked room." / "The plaza has never been so peaceful. Or so suspicious."
    - Staging: the plaza at golden hour. The village regulars peek out at the goose.
    - Hint: "Master the village where it all began."
28. **Maple Street's Worst Neighbour**
    - Epilogue: "Property listings on Maple Street now say:" / "\"Charming. Quiet. Goose nearby.\"" / "Nobody is moving in."
    - Staging: the goose sits on a doormat while the residents glare.
    - Hint: "Be the neighbour the whole street talks about."
29. **Park Closed for Renovation**
    - Epilogue: "Fountain Park is temporarily closed." / "Reason given: \"Goose.\"" / "The goose was not consulted, and has continued to visit."
    - Staging: a wide shot of empty benches and scattered picnic things, with the goose on the plinth.
    - Hint: "Spoil every pleasure the park has to offer."
30. **Downtown Shutdown**
    - Epilogue: "Shops shut early. The office went home." / "Downtown's new opening hours: whenever the goose is asleep."
    - Staging: people hurry away down the street while the goose stands by a shopping cart.
    - Hint: "Bring the busy part of town to a standstill."
