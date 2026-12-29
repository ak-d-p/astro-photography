# Design principles of astro-pipe

astro-pipe is a free web app that turns many photos of the night sky into one finished picture. It has two parts:

- **Stacker:** lines up the stars in many photos and adds the light, so the noise falls.
- **Editor:** brings out the faint light and the colour.

This file explains why the app feels the way it does, so that another app can carry the same spirit. It was written for a phone app that captures astrophotos, but sections 1 to 6 describe astro-pipe as it is on 29 December 2026.

**See it first:** [open the app](https://astro-pipe.vercel.app), stack at least 3 photos of the night sky, and watch the screen while it works. Code: [github.com/legendary-monk/astropipe](https://github.com/legendary-monk/astropipe).

**Where each idea comes from**

| Mark | Meaning |
|---|---|
| **[Owner]** | The owner of astro-pipe asked for it, or said that it works well |
| **[Claude]** | Claude, the AI that builds the app, chose it. It is a matter of taste and can change |
| **[Idea]** | A suggestion for the phone app. astro-pipe does not have it, and nobody has tested it |

---

## 1. The idea in one paragraph

Astrophotography is cool because you do it yourself. An app that hides the work behind one button and a spinner takes that away. So astro-pipe shows the real algorithm while it works, explains its decisions, and gives the user real tools for the craft. The app does the heavy calculation. The user makes the picture.

The owner's words for the feeling: "like Tony Stark at work", "SpaceX themed", and "we could see the algo working live".

## 2. Core principles

1. **Never invent anything.** [Owner] No generative AI in pictures. The app adds no star and no nebula that the camera did not record. The two tools that draw something, star spikes and star glow, say "Decoration" in their description.
2. **Photos stay on the device.** [Owner] No upload and no account.
3. **Show the real work, live.** [Owner; the strict form is from Claude] Every number, line and mark on the live screen is a measured value. If a value is not known, the app leaves it out. There are no fake progress animations.
4. **The craft belongs to the user.** [Owner] Automatic results are a starting point. The user can stretch the picture by hand, step by step, and change every step later.
5. **Easy for a beginner, deep for an expert.** [Owner] A beginner needs no settings. An expert finds exact values one level deeper, in the same app.
6. **Every tool must do something you can see.** [Owner] A tool with less than 5 % effect gets repaired or removed. Repair tools are the exception: on a picture without the fault, they correctly do nothing.
7. **Say why.** [Claude] The app gives a reason when it leaves out a photo or cannot run a tool.
8. **Prove it.** [Owner] Compare with the best other programs, on the same photos. Publish the tests that you lose too.

## 3. The live screen

This is the heart of the app, and the part that the owner liked most.

```
+----------------------------------------+------------------------+
|                                        | Adding the photos      |
|      the picture, growing              | 23 of 60 photos        |
|                                        | =======-------------   |
|   (o)-- 2.44 px  star width            |                        |
|                                        | Noise  4.6 times lower |
|         [ ]-- 0.25 %  noise of the     | \                      |
|               empty sky                |  \___                  |
|                                        |      ''---.....        |
+----------------------------------------+                        |
| | . . . . | . . . . | . v . .          | Drift of the stars     |
| Star width  2.32 px   - - - - -        |   . . .  .    18 px    |
| Sky         6.4 %     - - - - -        |        . . . .  o      |
| Weight      100 %     - - - - -        |                        |
| 20:00      frame0023.dng        20:03  | [        Stop        ] |
+----------------------------------------+------------------------+
```

The numbers in this sketch are examples.

**What the user sees, and why it works** [Claude: the exact form]

- **The picture grows in the middle.** It is the unfinished stack itself, not a prepared picture.
- **The brightness curve stays fixed.** It depends only on the noise of one photo. So the user sees the grain disappear. With automatic brightness, the picture would jump and hide the progress.
- **Labels point at real things.** A thin line goes from a value to the star or the patch of sky where it was measured. Each label stands on the side where the picture is darkest.
- **One mark for each photo.** A scale below the picture shows star width, sky brightness and weight. Move a finger over it to read any photo.
- **Noise falls along a curve.** A grey line shows the best possible result, 1/√n for n photos. A white line shows the measured result.
- **The drift of the stars is drawn** as one dot for each photo, with a scale in pixels.
- **Bad photos are named at once, with the reason:** "Clouds", "Blurred", "Too few stars", "Stars do not match the other photos".
- **The current step has a plain name:** "Finding the stars", "Lining up the photos", "Adding the photos", "Removing satellites", "Finishing the picture".

**Rules behind it**

- The show must not slow the work. Between updates, the app waits long enough that they take about 2 % of the stacking time (measured: 1 to 2.5 %, and up to 3.8 % in very short stacks). There is at least 0.9 seconds between two pictures.
- "Stop" is always in reach. When the device has enough free storage, the app saves its state about every 90 seconds, so an unfinished stack can continue later.
- The app asks the system to keep the screen on.

**What it does not do yet:** during a stack, the user can watch, inspect and stop, but not remove a photo. That comes after the stack, in the photo table.

## 4. How it looks

The main idea is a **black room**. [Claude] The picture is the only light. Instruments stand around it, like the marks on a camera lens. The owner compares it with SpaceX. That feeling comes from calm, few words and real numbers, not from rockets, glowing rings or fake code on the screen.

**Colour has a job** [Claude]

| Colour | Value | Only for |
|---|---|---|
| Black | `#000000` | Background, so nothing tints the colours that the user judges |
| Dark grey | `#1a1a1a`, pressed `#333333` | Buttons and controls |
| Grey | `#a6a6a6` | Less important text |
| Light grey | `#dedede` | Normal text, and the main button (with black text) |
| White | `#f4f4f4` | The chosen thing, and live values |
| Orange | `#f2a446` | Something that needs a look, such as a rejected photo |
| Red, green, blue | `#ff8478`, `#6fd490`, `#86b2ff` | The colour channels of the picture |

There is no accent colour. All greys are neutral. If orange appears, it means something.

**Other choices** [Claude]

- **One font:** National Park, an open font that looks like engraved letters on an instrument. All digits have the same width, so live numbers do not shake.
- **One pointer shape:** a small white triangle marks the chosen thing, like the index mark on a lens.
- **Sliders look like scales** with ticks and a needle. The line is lit from "no effect" to the needle.
- **Controls behave like lamps:** they light up at once and go dark in 0.28 seconds.
- **Almost no decoration:** corners of 3 pixels, thin lines, no gradients on controls, no cards inside cards.
- **Motion only shows a change.** When the system asks for less motion, the app turns off the fade of its controls and the opening animation.
- **Touch size:** controls are 44 pixels high for a finger, and 30 for a mouse.

## 5. How it works: the mechanics

**One path, two depths** [Owner: the goal. Claude: the form]
- Choose photos, and the stack starts. No settings are necessary.
- "Stack settings" is closed at the start. Inside it, "Exact settings" is one level deeper.
- Each session starts with the automatic choice again.

**Explain by doing** [Claude]
- The start page has one line that runs from a noisy photo to the finished picture. Drag along it, and the picture changes: 1 photo, 4, 16, 64, then stretch, colour and stars. It shows what the app does without a tutorial.
- This picture is drawn, and the page says so.

**The reveal** [Claude]
- After the stack, one single photo stands beside the result, with a line to drag between them. This is the moment when the user sees what the night was worth.
- Below it stand the facts, for example "70 of 71 photos", "7 minutes of light", "8.1 times lower noise".

**The craft loop** [Owner]
1. Set a small stretch with Levels, Curves or Hyperbolic.
2. See the result, the new histogram, and how much is lost to black and white.
3. Press "Apply and next pass", and repeat.

Each pass stays in a strip below the picture. Open an old pass and change it, and the later ones are calculated again. Settings can be saved and used for another picture.

**Work without fear** [Claude]
- Undo is a short tap with two fingers. The history returns to any step.
- Hold "Compare" to see the picture as it was opened.
- Layers and crop do not destroy anything.

**The app gives advice, the user decides** [Claude]
- One sentence, only when it matters and only from measured data. Example: "Most of the noise in these photos comes from the camera. Next time, expose about 10 seconds if the stars stay round."
- When the user makes a choice that cannot work, the app replaces it with one that works and says why.
- A photo that the app could not use cannot be forced in. The user can leave out more photos.

**No dead ends** [Claude]
- Unfinished features stay hidden. There are no grey buttons with "soon".
- An error says what to do next. Example: "This spot is almost grey: too little colour to select."

## 6. Words

[Claude]

- Short, common words. "3.9 times lower noise", not "+11.8 dB".
- Buttons say what happens: "Stack photos", "Continue in the editor".
- Always give the unit, and explain it by its place: "2.44 px star width" beside the star.
- No praise, no exclamation marks, no jokes in errors.
- Say what is not known or not tested.

## 7. For a phone app that captures the photos

Everything in this section is **[Idea]**.

**Our interface is not ready for a dark field.** It is white on black, made for a tablet or a computer. White light spoils night vision. So use a dim red mode outdoors. In that mode, orange, green and blue all look alike, so a warning needs a word, a shape or a vibration, and never only a colour.

**The same principles, at capture time**

| In astro-pipe | In a capture app |
|---|---|
| The unfinished stack grows on the screen | After each exposure, the real stack grows on the phone |
| Labels point at a star and at the sky | Labels show star width, shake and sky brightness, measured in the last photo |
| One mark for each photo, orange when left out | The same, with the reason: "Phone moved", "Cloud", "Out of focus" |
| Noise curve against the best possible | The same curve helps the user decide: take 50 more, or stop here |
| Drift of the stars | Drift of the framing, and when to aim again |
| Advice about the next night | Advice in time for the next photo |
| One photo against the stack at the end | The same reveal, still under the sky |

**Keep the craft in the user's hands**
- The user chooses the target, finds it, builds a steady support, focuses and gives the start command. The app measures, guides and warns.
- Without a tripod, steadiness is part of the game. Show the shake as a live instrument that gets calm when the phone gets calm.
- A check before the start can feel like a launch: support, focus, framing, storage, battery. Each line shows a measured value, and the user says "go".
- Dark and flat frames are a step of the mission, with one sentence that says why. Afterwards, show what they improved.
- Let the user overrule the app, and say honestly what it will cost.

**Protect the night**
- Taking photos comes first. The live view must never delay the next exposure.
- Save each original photo at once. A crash must not lose a photo.
- Large controls, few words, one hand. Vibration helps when the user looks at the sky and not at the screen.

## 8. Lessons that cost us time

- **Real photos show faults that synthetic ones do not.** Our tests with drawn stars passed. Then real photos showed a dark hole beside the Orion Nebula, and a bright disc in 4 of 9 real phone sessions. Test with real phones and real skies from the first week.
- **Tools that work on paper can do nothing in practice.** After a stretch by hand, more than half of the 83 tool settings that we measured changed less than 5 % of the picture. Measure the effect of each tool on a real picture.
- **Hidden features do not exist.** The buttons for dark and flat photos were inside the expert settings, and the owner could not find them. Now they stand below the main button.
- **Too simple is also wrong.** The owner rejected the first editor as "oversimplified". People who love this hobby want real controls.
- **"Too AI-made" is useful feedback.** The owner said this about an earlier design. The answer was one strong idea, the black room, and a reason for each colour and line. The owner liked the result.

## 9. Test for a new feature

1. Is every value on the screen real?
2. Does the user do something, or only watch?
3. Can a beginner ignore it, and can an expert control it?
4. Does the user see a clear effect?
5. If it fails, does it say why and what to do next?
6. Would the screen still be good without its decoration?

If one answer is wrong, change the feature before you build it.

## 10. What you may use

- **Ideas:** use the principles in this file, and give your app its own name and look.
- **Code:** astro-pipe is under GPL-3.0-or-later. An app that contains its code must be published under the same licence, with its source. Check this against the rules of the app stores before you copy code.
- **Font:** National Park has the SIL Open Font License 1.1, which allows use in an app.
- **SpaceX** is only a comparison for the feeling. Do not use the name, logo or pictures of SpaceX or any other company.
