# Security

fitget handles Google sign-ins and health data, so please report security problems privately.

Use GitHub's **Report a vulnerability** button on the repository's **Security** tab. Please don't open a public issue. Say what you found and how to reproduce it. You'll get an answer within a week.

What fitget does with your data:

- Your Google login stays in the iPhone's Keychain, or in the Mac app's own keychain item. It passes through iCloud once, from the Mac to the phone, and the phone deletes it from iCloud straight after.
- Health data is stored only on your devices, and fitget sends it nowhere except back to you.
- The designer's server listens on `127.0.0.1` only.
