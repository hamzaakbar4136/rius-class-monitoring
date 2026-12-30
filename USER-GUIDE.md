# RIUS Class Monitor user guide

## Common controls

The navigation bar switches pages according to your roles. On phones, swipe along the bottom bar to reach more pages.

- **Help and Close** Open the guide for the current page. Choose another page in the guide to read its instructions. Close or press Escape to return.
- **Moon / sun** Switch between light and dark mode on this device.
- **Sign out** End the session and return to Sign in. Submit any drafts and check pending uploads first.

## [Sign in](https://rius-class-monitoring.vercel.app/login)

Use your RIUS account email and password. The home address opens this page. An existing session takes you to the appropriate page for your primary role.

- **Show password** Reveal or hide what you typed.
- **Sign in** Open Dashboard for admins, Monitor for monitoring staff, or My requests for teachers. If your profile is inactive or missing, ask an administrator to check Users.

## [Monitor](https://rius-class-monitoring.vercel.app/monitor)

Check attendance for one date and time slot. Open the schedule while online. All rooms in a slot appear in one list, sorted by room number.

- **Previous, date and Next** Move one day back, pick a date, or move one day forward.
- **Now and time slots** Now returns to today in Pakistan and selects the current period, or the first slot between classes. Select any time button to check that period.
- **Search and filters** Search by teacher, room, section or subject. Narrow the list by building, department, teacher code or room. Assigned building and department are initial filters.
- **Unchecked only and Reset** Show only classes still awaiting a check. Reset clears the search and filters while keeping your attendance edits.
- **Present, Absent and Late** Absent records the absence with an optional reason. Makeup details are linked after approval. Late fills in the current Pakistan time. Edit Arrival time before submitting if needed.
- **Mark unchecked present** Mark only the visible unchecked classes present. Existing decisions stay unchanged. Review the list before using this shortcut.
- **Undo and Reset attendance** Undo restores the last edited class, including only the last class of a bulk action. Reset attendance returns a single class to Unchecked. Submit corrections to save them to the shared record.
- **Copy report** Copy one class report to your clipboard for sharing. It does not send a message or submit attendance.
- **Submit** Save every edited class for the selected date and slot, including those hidden by filters. Other slots keep separate drafts. Unmarked classes stay unchecked. Submit becomes available after edits finish saving locally.
- **Offline and Retry sync** Offline submissions stay in this browser until the connection returns. Keep the page open or reopen Monitor online with the same account. Retry sync attempts uploads again. Wait for confirmation before clearing site data or switching devices. A conflict means another record is newer. Check it before making corrections.

## [Dashboard](https://rius-class-monitoring.vercel.app/admin)

See scheduled periods, attendance, pending requests and open absences. Completion is the percentage of scheduled periods checked. Future periods in the selected range count toward the total.

- **Day, Week, Month and date** Report on the selected day, Monday–Sunday week or calendar month. Select a chart bar to open that day.
- **All departments and All teachers** Restrict the report to one department or one teacher. Choose a teacher to see individual statistics.
- **Ongoing now and Clear filters** Ongoing now switches to today’s current classes. Clear filters removes department, teacher, live and attendance filters.
- **Scheduled, Present, Absent, Late and Unchecked** Select a status card to filter class details. Select it again or choose Scheduled for the full list. Overview totals still cover the broader selection.
- **Refresh and Enable alerts** Refresh immediately, or let the open dashboard refresh every 30 seconds. Allow browser alerts for changes to absence and pending request counts. Select Alerts on to turn them off.
- **Record attendance and Manage timetable** Open Monitor to check classes or Timetable to review and publish schedules.
- **Pending requests and open absences** Open Makeup approvals to review requests or follow up on absences for the date range.
- **Copy summary** Copy the selected totals and incident details to paste into WhatsApp. Review before sharing.
- **Print / PDF and Excel** Open the print dialog and choose Save as PDF, or download an Excel file with attendance, weekly, teacher, department and daily sheets. The status filter applies to the attendance detail sheet.
- **Show 100 more and Activity log** Expand the list of classes or inspect the latest 100 logged changes and who made them.

## [Timetable](https://rius-class-monitoring.vercel.app/admin/timetable)

Import, inspect and publish a schedule. The effective date determines when it applies. A replacement for an existing date can affect historical reporting.

- **Effective from, Three PDFs and Excel or CSV** Choose the start date, then select your import method.
- **Choose all three PDFs together and Choose PDF** Select class, teacher and classroom PDFs together for automatic identification. For ambiguous files, use each individual picker. Check page counts and the preview.
- **Download template and Choose Excel or CSV** Get the example spreadsheet or load your file for review. Use the first sheet and a separate row per period.
- **All, Review, Added and Removed** See all proposed rows, flagged rows, additions or removals compared with the published schedule. A changed row can appear as both removed and added.
- **Search rows, Previous and Next** Find a subject, section, teacher or room and move through pages of 25 rows. Scroll sideways for more columns.
- **Edit cells, Remove and Add period** Correct values directly in the table, remove a proposed period, or insert a new one. Removed comparison rows are read-only.
- **Reset edits** Discard edits and reload the original preview.
- **Publish timetable** Check conflicts and resolve invalid times, duplicates and missing course or section fields. Confirm to publish the full set, including rows hidden by filters.
- **Edit / restore and Cancel** Open a saved version for editing. Choose the intended effective date and publish to restore it. Cancel leaves the restore preview without publishing.

## [Users and roles](https://rius-class-monitoring.vercel.app/admin/users)

Create accounts, change roles and manage access. Use a unique email for each person. One account may hold several roles.

- **Create user** Choose a role. For a teacher, select their timetable entry and confirm the name and code. Linked teachers are disabled. Enter the email and password and choose Create user.
- **Search accounts** Find a user by name, email or role.
- **Edit roles** Open the account editor. Admin manages the system. Monitor checks classes. Teacher submits makeup requests. Tick all applicable roles. You cannot remove your own admin access.
- **Assigned building and department** Set initial filters for monitoring. Leave blank to show all. These filters do not restrict access.
- **Update roles and profile** Save the checked roles, name, teacher code and assignments. Look for confirmation. The user should refresh or sign in again to see new navigation.
- **Close editor** Discard unsaved form edits and collapse the editor.
- **Deactivate and Activate** Suspend or restore access while keeping account history.
- **Reset password** Enter a new password of at least eight characters for another user and press Reset password. Updating roles does not change the password.
- **Delete account** Permanently remove another account after confirmation. Deactivate accounts with linked makeup history instead.

## [Makeup approvals](https://rius-class-monitoring.vercel.app/makeups)

Review teacher requests, schedule replacements and check available rooms.

- **Teacher requests, Approve and Reject** Open the request list. Select a free room and add an optional note before approving or rejecting. Approval adds the class to monitoring. A booking conflict requires another room or time.
- **Mark completed** Use after the approved makeup has taken place.
- **Absences and Show all dates** Open missed classes. Show all dates clears a date range carried over from Dashboard.
- **Date, Proposed time, Proposed room and Status** Update follow-up details on an absence. Pending, Completed and Cancelled track the obligation. Proposal fields do not reserve a room.
- **Arrange makeup, Book makeup and Close** Choose a date, time and free room. Book makeup reserves the room and adds an approved class. An active teacher account with a matching code is required. Close dismisses the booking form.
- **Free rooms** Select a date and time slot to list rooms available then. Viewing the list does not reserve a room.

## [My requests](https://rius-class-monitoring.vercel.app/makeup-request)

View your synced absences and submit makeup requests. The open page refreshes every 15 seconds.

- **Refresh and Request makeup** Refresh loads your latest attendance. Select Request makeup beside a missed class to use its course, section, original date and period. These details are locked. Choose a new date, slot and room and enter your reason.
- **New request** Starts a separate request without a linked absence. Enter the course and section manually.
- **Course, section and dates** Enter the course, exact section, missed date and desired replacement date.
- **Requested time slot and Available room** Choose a time, then a room from the available list. Try another time if no room is free.
- **Submit for approval** Enter the reason and send the request. Check its status and admin notes below. Wait for approval before using the room.

## [Excel export](https://rius-class-monitoring.vercel.app/excel)

Work with the official committee workbook and teacher incidents. For general attendance summaries use Dashboard.

- **Choose workbook** Load an Excel workbook and review imported rows and any flags. The workbook is stored in this browser.
- **From, To, Teacher and Makeup** Filter by date range, teacher name or code, and makeup status.
- **Export rows** Download the filtered rows as a spreadsheet.
- **Committee export** Use the uploaded workbook and matching monitoring records to generate a committee copy. This button requires a workbook.
