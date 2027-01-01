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
        + '  <div class="card-h">'
        + '    <div>'
        + '      <h3 style="margin:0;font-size:16px;">Projet JNANE EL-MANZAH</h3>'
        + '      <p class="muted" style="margin:6px 0 0 0;font-size:13px;">Application de gestion de livraison d\'appartements intégrée à ChantierPro.</p>'
        + '    </div>'
        + '    <div style="display:flex;gap:8px;flex-wrap:wrap;">'
        + '      <a class="btn ghost" href="livraison-appartements/index.html" target="_blank" rel="noopener">Ouvrir dans un nouvel onglet</a>'
        + '    </div>'
        + '  </div>'
        + '  <div class="livraison-embed-wrap">'
        + '    <iframe class="livraison-embed-frame" src="livraison-appartements/index.html" title="Gestion de livraison des appartements - JNANE EL-MANZAH" loading="lazy"></iframe>'
        + '  </div>'
        + '</div>';
    }
  });
})();
