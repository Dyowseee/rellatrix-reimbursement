# Setup

## 1. Google Sheet (same spreadsheet as before)
- Tab `Employees`: A Employee #, B Complete Name, C Group, D Email (leave blank), E Approval
- Tab `Rotation`: A Group, B Current Shift
- Tab `Form Responses 1`: add headers AA Transaction, AB Employee #, AC Week, AD Request Time, AE Status

Paste your employee list into A and B. Row 1 of each tab is the header.

## 2. Google Cloud
1. Create a project; enable the Drive API and Sheets API.
2. OAuth consent screen: External, then publish to Production (Testing tokens expire in 7 days).
3. Create a Web OAuth client with redirect URIs
   `http://localhost:3000/api/auth/callback/google`, the same path on your live domain,
   and `https://developers.google.com/oauthplayground`.
4. In OAuth Playground, turn on "Use your own OAuth credentials" in settings. Authorize as
   jbabasa@rellatrix.com with scopes `https://www.googleapis.com/auth/drive` and
   `https://www.googleapis.com/auth/spreadsheets`. Copy the refresh token.
That account needs edit access to the Sheet and the folder.

## 3. Run
Copy `.env.example` to `.env.local`, fill it in, then `npm install` and `npm run dev`.

## Daily admin
- Approve a new email link: type `Approved` in Employees column E.
- Wrong link: clear columns D and E.
- Let someone resubmit: set their row's AE to `Cancelled`.
- Rotate shifts: edit Rotation column B.
