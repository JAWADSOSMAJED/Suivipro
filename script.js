
/* ==================================
   BTP PROJECT MANAGER
   Connexion Supabase
================================== */

// Informations de connexion
const SUPABASE_URL = "https://nrhpqljtgwtxhriuqtkc.supabase.co";
const SUPABASE_KEY = "sb_publishable_S8Uk99pA-kj6uUARJ__9_g_-qNjk3PI";

// Initialisation
const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

// Test de connexion
async function testerConnexion() {

    console.log("Test de connexion Supabase...");

    const { data, error } = await supabaseClient
        .from("projets")
        .select("id")
        .limit(1);

    if (error) {
        console.error("Erreur :", error.message);
    } else {
        console.log("Connexion Supabase réussie !");
        console.log("Requête exécutée avec succès.");
    }
}

testerConnexion();
