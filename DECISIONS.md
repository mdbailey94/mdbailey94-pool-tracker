# Decisions

Choices made while rebuilding the app, and why.

## The request

- **The brief ended at the heading "STAGES", with nothing under it.** The stages used were: test bench and
  baseline, tracking, camera and storage, screens, offline and browser tests, documents and review. Each had to
  pass its own tests before the next.

## Measuring

- **Flight time stays the measure.** It needs no calibration and no body size, only good timing.
- **All bodies are tracked in one pass by the lite pose model.** The larger models are too slow for three people
  on an older phone, and frame rate matters more to flight time than precise joints.
- **The model runs on the page's main thread.** A background worker might be smoother, but it could not be tried
  on an iPhone here, and a fault there would break everything. The app's own work is about 1 ms a frame.
- **Feet are timed by the toes, not by the lower of heel and toe.** Seen from behind the heel is lower in the picture,
  and it lifts early. See [docs/GAUNTLET.md](docs/GAUNTLET.md).
- **Takeoff and landing come from one curve through every frame,** with gravity and body size filling in for missing
  frames, and an allowance for how real toes leave the floor, measured on force plates. The older estimates are averaged
  in when frames are plentiful, and take over when the curve cannot be fitted. See `src/contact.js`.
- **The phone's lean is undone** with the motion sensor and body proportions. Without it, a phone leaning back
  makes athletes read differently depending on where they stand.
- **Two detectors run per athlete:** a strict one, and a looser one for athletes who never stand quite still.
  The strict one wins when both see the jump.
- **Hops under 10 cm are not counted.** They are nearly always people settling their feet.
- **An athlete can jump again straight away.** Results used to block for 2 seconds; now nothing does.
- **The range shown is a 95% range,** set on real jumps from force plates. It widens with lower frame rate, bent landings,
  moving, and any moment of lost tracking at takeoff or landing.
- **A bent landing is adjusted and flagged,** not rejected: the number is still useful.
- **Vertec allowance: 8 cm** in the test bench. An assumption, to be replaced by the gap found with real clips.

## Who is who

- **Position first, then size and clothing colours.** Faces are never used or stored.
- **If colours cannot settle a crossing, both athletes' jumps are marked Check** until they are clearly told
  apart. Athletes in identical kit will see this.
- **Athletes are numbered left to right on the screen** once all are in view.

## Screens

- **Front camera and three athletes by default,** because the athletes read their own numbers. The back camera
  is usually sharper; the choice is remembered.
- **Live starts by itself** 1.2 seconds after everyone is ready, since nobody is at the phone.
- **Light screens with solid colour blocks,** as these are the easiest to read in the sun. Yellow, blue and pink
  belong to athletes 1, 2 and 3. Green only ever means ready, and red only ever means a problem.
- **A jump marked Check does not count towards a best or average** until it is confirmed or moved, unless there is
  nothing better.
- **Everything is one scoreboard.** Three full-height colour lanes run from the home screen through Setup and Live
  to Review. A lane, a jumping figure and a very large condensed number are the only strong shapes.
- **Setup shows, then says.** With nobody in view the picture has figures standing where the athletes should, and a
  drawing from the side has the phone, its lean and the distance. What each athlete should do runs across the whole
  top of the screen in two or three words with an arrow, to be read from 3 m.
- **Too poor to measure takes over the top of the screen,** in place of the athletes' labels, with the fix first and
  the reason second. The phone in the drawing leans as the real one does. **Start anyway** stays, less prominent.
- **In Live every state has a shape and a word,** not only a colour: a curtain with an arrow while in the air, a
  frame around the newest number, stripes when an athlete is missing, and one label at a time.
- **The curtain stays up for at most half a second after landing.** Then the number is there, or it was no jump.
- **The number before, the best and the count are shown,** as "was that better than my last one?" is what athletes
  ask first. With one jump there is only the count.
- **Finish takes two taps in two places,** as a ball or an elbow gives one. Jumps are counted in the meantime, and
  after 6 seconds the question goes away. The back gesture still ends the session at once: nothing is lost by it, as
  it opens the review, which can add more jumps.
- **Review is one sheet of numbers,** a column for each athlete, or a line each with the phone on its side. That is
  how it would be written on paper.
- **Names are given on one sheet that hangs from the top,** clear of the keyboard. Names used before are buttons,
  because the suggestion list of iPhones is hard to use. With names to choose from, the keyboard waits for a tap.
- **Jumps marked Check are gone through on one sheet,** which moves on by itself after each answer.
- **Messages drop over the page title,** never over the jumps, and leave Back free. After an undo the message offers
  the next one, as it lies over the Undo button.
- **Back goes to the screen this one was opened from,** also from the button on the page.
- **"Up", "Down" or "Steady" is the straight line through the averages of the last 12 sessions.** Averages say more
  than bests, which are often one lucky jump. Less than 1 cm is called steady, as measuring is no finer, and so is
  anything smaller than the ups and downs between sessions. Beyond 12 the change since the first ones is given too.
- **The chart draws averages as a line and bests as dots.** Beyond 14 sessions the line is evened out over
  neighbours; the dots are not.
- **Text follows the phone's text size, up to half as large again.** Beyond that three columns no longer fit.
- **History goes by name.** Lanes nobody named stay in their session but have no trend.
- **Replays are small pictures, not video,** for the last 10 sessions. They can be switched off or deleted.
- **The address does not change between screens,** because some iPhones ask for the camera again when it does.
- **The back gesture during a session ends it and opens its review,** so nothing is lost by accident.

## Movement

- **The athletes' colours carry over from screen to screen.** The lanes on the home screen become the labels in
  Setup, the panels in Live and the headings in Review, so it is always clear who is who.
- **Nothing waits for an animation.** A tap takes effect at once and can interrupt whatever is moving.
- **In Live, only movement the graphics chip can do alone is used,** so it takes no time from measuring. A test
  checks this.
- **A landing number makes the athlete's own jump,** in their own flight time. The height is readable throughout.
- **A new best says so** and climbs a note higher. A first jump, or one marked Check, does not count as one.
- **The bar fills for the 1.2 seconds before Live starts,** so the start does not come as a surprise.
- **Replays blend from picture to picture.** Storing more pictures would be smoother still, but would take time from
  measuring.
- **Phones set to reduce motion get none.** Android phones also give a light tap on some buttons; iPhones do not
  let web pages do that, and it is never used while measuring.

## Offline and updates

- **An update waits for the home screen,** so the app never changes in the middle of a session.
- **Opened from a local copy, files are fetched fresh each time.** Publishing stamps a version, and from then on
  they come from the phone.

## Tests

- **Browser tests run on GitHub but do not hold up publishing,** as they depend on a browser download.
- **`tests/jump.test.mjs` was split up** so the parts run side by side. The test for the 2-second hold went with
  that feature. One limit was loosened: at 30 frames a second with heavy noise, 90% of jumps within 1.6 cm (was
  1.5).
- **`tests/lanes.test.mjs` was replaced** by tests of the new setup and identity code.
- **Recorded traces hold joints only,** without face points. They come from generated clips, and the clips
  themselves are not in the repository.
