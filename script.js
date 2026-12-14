
/* BTP PROJECT MANAGER
   AUTHENTIFICATION SUPABASE
*/

const SUPABASE_URL = "https://nrhpqljtgwtxhriuqtkc.supabase.co";
const SUPABASE_KEY = "sb_publishable_S8Uk99pA-kj6uUARJ__9_g_-qNjk3PI";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

const loginForm = document.getElementById("loginForm");
const message = document.getElementById("message");
const userPanel = document.getElementById("userPanel");
const userInfo = document.getElementById("userInfo");
const logoutBtn = document.getElementById("logoutBtn");

// Affichage de la session
async function afficherSession() {
  const { data, error } =
    await supabaseClient.auth.getSession();

  if (error) {
    message.textContent = error.message;
    return;
  }

  const session = data.session;

  if (session) {
    loginForm.hidden = true;
    userPanel.hidden = false;

    userInfo.textContent =
      "Utilisateur connecté : " + session.user.email;

    await testerConnexion();
  } else {
    loginForm.hidden = false;
    userPanel.hidden = true;
  }
}

// Connexion
loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  message.textContent = "Connexion en cours...";

  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;

  const { error } =
    await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

  if (error) {
    message.textContent = "Erreur : " + error.message;
    return;
  }

  message.textContent = "Connexion réussie !";
  await afficherSession();
});

// Test de la base de données
async function testerConnexion() {
  console.log("Test de connexion Supabase...");

  const { data, error } = await supabaseClient
    .from("projets")
    .select("id")
    .limit(1);

  if (error) {
    console.error("Erreur base de données :", error);
    message.textContent = "Erreur d'accès aux projets.";
  } else {
    console.log("Connexion Supabase réussie !");
    console.log("Accès à la table projets autorisé.");
  }
}

// Déconnexion
logoutBtn.addEventListener("click", async () => {
  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    message.textContent = error.message;
    return;
  }

  message.textContent = "Vous êtes déconnecté.";
  await afficherSession();
});

// Vérification de la session au démarrage
supabaseClient.auth.onAuthStateChange(
  (event, session) => {
    if (event === "SIGNED_OUT" || event === "SIGNED_IN") {
      afficherSession();
    }
  }
   function afficherApplication(connecte) {
    const app = document.getElementById("appContent");
    const login = document.getElementById("loginSection");

    if (app) {
        app.style.display = connecte ? "block" : "none";
    }

    if (login) {
        login.style.display = connecte ? "none" : "block";
    }
}
);

afficherSession();
