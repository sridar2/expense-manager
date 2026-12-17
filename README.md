# Expense manager (Capacitor app)

Source layout (the Capacitor project root):

- www/: the web app (index.html, js/security/, js/settings/)
- www_icons/: icon page
- android/: Android project, including the Java sources under android/app/src/main/java/
- capacitor.config.json, package.json: Capacitor configuration and dependencies

Generated and secret files are ignored by .gitignore. Card numbers, payee names and UPI IDs must not be stored in this repository.
