# Show Password + Save to Google/Browser Password Manager

## What changes

### 1. Show/hide password toggle
On the sign-in, sign-up, and reset-password screens, add an eye icon inside each password field that toggles between hidden dots and plain text. Same pattern already used in the Manage Users dialog.

Fields getting the toggle:
- Sign In → Password
- Sign Up → Password
- Reset Password → New Password and Confirm Password

### 2. Let Google / the browser offer to save the password
Browsers (Chrome/Google Password Manager, Safari Keychain, Android autofill) only prompt to save when the form is marked up correctly. Today the auth form is missing those hints, so the "Save password?" prompt does not reliably appear.

Adjustments:
- Give the email input `autocomplete="username"` and `name="email"`.
- Sign-in password: `autocomplete="current-password"`, `name="password"`.
- Sign-up and reset-password fields: `autocomplete="new-password"`.
- Ensure the login form is a real `<form>` with a submit button (already true) so the browser detects a successful credential submission.

This is all standard browser autofill — no third-party Google sign-in is added. If you also want a "Continue with Google" button (one-tap sign-in with a Google account instead of a password), say so and I'll add that as a separate step.

## Technical notes

- `src/pages/Auth.tsx`: add `showLoginPassword` / `showSignupPassword` state, wrap password `Input`s in a relative container with a ghost icon button using `Eye` / `EyeOff` from lucide-react, add `autocomplete` and `name` attributes.
- `src/pages/ResetPassword.tsx`: same toggle treatment for both fields, `autocomplete="new-password"`.
- No backend, schema, or auth-provider changes.
