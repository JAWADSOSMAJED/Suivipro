
console.log("BTP PROJECT MANAGER");

async function testerConnexion() {
  const { data, error } = await supabaseClient
    .from("projets")
    .select("id")
    .limit(1);

  if (error) {
    console.error("Erreur Supabase :", error.message);
  } else {
    console.log("Connexion Supabase réussie !");
  }
}
