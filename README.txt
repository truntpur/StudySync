StudySync demo extension — Chrome or Edge  v1.5.0

Load or reload:
1. Open chrome://extensions  (or edge://extensions)
2. Turn on Developer mode (top right)
3. First time: Click Load unpacked and select this folder (StudySync)
   Already loaded: click Reload on the StudySync card
4. Pin the StudySync icon and click it

What's new in 1.5.0:
- Delete all: after a confirmation that shows the count, removes every
  saved task, hides the demo plan, and clears the timer, due alarms,
  and done state. If any of those tasks had been sent to calendars, a
  bulk Remove from calendars panel offers one Apple cancellation .ics
  and Google/Outlook links, with the titles listed.
- Help (? in the header): short instructions for adding tasks, the
  timer, deleting, calendars, export/import, auto-expiry, and reload.
- Tasks can only be added with a due time or study start in the
  future. Import .ics skips past events and tells you how many.
- Saved tasks are removed automatically when their due time passes,
  or when the study block ends if there is no due time. This runs
  when the popup opens, on a timer while it is open, and in the
  background if the popup is closed. Demo tasks are left alone.
  Calendar copies are not changed.

What's new in 1.4.0:
- Export to Apple, Export to Outlook, and Export to Google each
  download an .ics of every saved task that has a due date or study
  start, and mark those tasks as sent to that calendar.
  - Apple: open or double-click the file to add it to Calendar.
  - Outlook: opens the Outlook Calendar home (a direct “Upload from
    file” URL could not be verified). Click Add calendar, then
    Upload from file, and choose the downloaded .ics. Use
    “Outlook (JHU/work)” for outlook.office.com.
  - Google: opens Google Calendar Import/Export
    (calendar.google.com/calendar/r/settings/export). Choose the
    file and click Import.
- Import .ics reads a StudySync export back into your task list
  and skips events whose UID is already present.

What's new in 1.3.1:
- Fix: after you mark a task done, deleting it (including your only
  task) now clears the timer, the celebration, and the due chip, and
  shows an empty state when nothing is left. Deleting the task the
  timer is running on also stops and resets the timer.

What's new in 1.3.0:
- Delete any task, including the built-in demo items on Today and
  Queue. Demo items are hidden (not destroyed); use "Restore demo
  tasks" to bring them back. User-added tasks are removed from the
  extension after you confirm.
- If you had sent a task to a calendar, deleting it first opens a
  "Remove from calendars" panel with one button per calendar:
  - Apple Calendar: downloads a cancellation .ics that uses the same
    UID, METHOD:CANCEL, STATUS:CANCELLED, and an incremented
    SEQUENCE. Open the file to try to remove the event. This is
    unreliable — Apple Calendar often ignores a cancel file for an
    event you added by importing (or opening) a .ics, rather than
    by accepting an emailed invitation. If the event is still there,
    search in Calendar (Cmd+F) and delete it yourself.
  - Google Calendar: opens a search for the event title. Open the
    event and click Delete.
  - Outlook: opens your Outlook Calendar (outlook.live.com, or
    outlook.office.com if you used the JHU/work button). A calendar
    search URL could not be verified, so the calendar view opens
    instead — use the search box for the title, then click Delete.
- Each user task keeps a stable UID in its .ics file. After you
  click Add to Outlook, Google, or Apple, a small badge shows where
  it was sent.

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
the .ics file. StudySync has no calendar account access, so it
cannot delete events for you.

If a study start is set, the calendar block runs from that start
through start + estimated minutes. Otherwise the block ends at the
due time and starts estimated minutes earlier.

Demo script (~90 seconds):
- Today: tonight's Calc HW #1 plan + 50/10 timer (Pause / Mark done)
- Week: Thu–Sun from Canvas + Apple Calendar (Eastern)
- Queue: priority scores (urgency-first until class ranks are set)
- Mark done: short congratulations, Sunday stays open
- Add task: save a task, then Add to Outlook, Google Calendar, or
  Apple Calendar. Or use Export to Apple / Outlook / Google for all dated tasks.

No account login required for the demo.
