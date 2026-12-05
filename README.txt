StudySync demo extension — Chrome or Edge  v1.2.0

Load or reload:
1. Open chrome://extensions  (or edge://extensions)
2. Turn on Developer mode (top right)
3. First time: Click Load unpacked and select this folder (StudySync)
   Already loaded: click Reload on the StudySync card
4. Pin the StudySync icon and click it

What's new in 1.2.0:
- Add to Google Calendar: opens a prefilled Google Calendar event in a
  new tab. Click Save in Google Calendar to add it.

What's new in 1.1.0:
- + Add task: save a study task (title, course, due date and time,
  estimated minutes, priority, and an optional study-block start).
  Tasks are stored in the extension and appear on Today and Queue.
  You can delete a task you added.
- Add to Outlook: opens a prefilled Outlook Calendar event in a new
  tab (outlook.live.com). Click Save in Outlook to add it. Use
  "Outlook for work (JHU)" if you want outlook.office.com instead
  (school or work account).
- Add to Apple Calendar: downloads a .ics file. Open that file on
  your Mac to import the event into Apple Calendar. The file includes
  a 10-minute reminder.
- Export all (.ics) downloads one calendar file for every saved task
  that has a due date or a study start time.
- If a task has a due date, StudySync schedules a notification about
  10 minutes before it is due (or at the due time if that window has
  already passed).

Calendar times use your computer's local timezone (America/New_York
on campus). Outlook and Google Calendar only create a draft — you
still click Save. Apple Calendar adds the event only after you open
the .ics file.

If a study start is set, the calendar block runs from that start
through start + estimated minutes. Otherwise the block ends at the
due time and starts estimated minutes earlier.

Demo script (~90 seconds):
- Today: tonight's Calc HW #1 plan + 50/10 timer (Pause / Mark done)
- Week: Thu–Sun from Canvas + Apple Calendar (Eastern)
- Queue: priority scores (urgency-first until class ranks are set)
- Mark done: short congratulations, Sunday stays open
- Add task: save a task, then Add to Outlook, Google Calendar, or
  Apple Calendar

No account login required for the demo.
