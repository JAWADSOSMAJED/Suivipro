/* =========================================================
   ChantierPro - SOSMAJED - Livraison d'appartements (intégré)
   ========================================================= */
(function () {
  'use strict';
  const App = window.App;
  const { esc } = App;

  App.view('livraisonAppartements', {
    title: 'Livraison appartements',
    subtitle: 'Suivi de livraison par projet, GH et immeuble',
    render: function (root) {
      root.innerHTML = ''
        + '<div class="card livraison-embed-card">'
        + '  <div class="livraison-embed-wrap">'
        + '    <iframe class="livraison-embed-frame" src="livraison-appartements/index.html?v=3" title="Gestion de livraison des appartements - JNANE EL-MANZAH" loading="lazy"></iframe>'
        + '  </div>'
        + '</div>';
    }
  });
})();

