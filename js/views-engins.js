/* =========================================================
   ChantierPro — SOSMAJED — gestion des engins de chantier
   ========================================================= */
(function () {
  'use strict';
  const App = window.App;
  const { esc, num, n, money, el, fmtDate } = App;

  const TYPES = [
    'Pelle mécanique', 'Nacelle élévatrice', 'Pompe à béton', 'Camion-toupie',
    'Compacteur', 'Grue mobile', 'Bétonneuse', 'Groupe électrogène',
    'Vibroreuse', 'Chargeuse', 'Autre'
  ];
  const STATUTS = ['Disponible', 'En service', 'En panne', 'En maintenance', 'Réservé'];
  const ENERGIES = ['Gazole', 'Essence', 'Électrique', 'Hybride', 'Autre'];

  function datesVisite(r) {
    return r && r.prochaineVisite ? App.daysTo(r.prochaineVisite) : null;
  }

  function visiteHTML(r) {
    if (!r.prochaineVisite) return '<span class="muted">—</span>';
    const j = datesVisite(r);
    const texte = esc(fmtDate(r.prochaineVisite));
    if (j != null && j < 0) return '<b style="color:var(--danger)">' + texte + '</b>';
    if (j != null && j <= 30) return '<b style="color:var(--warn)">' + texte + '</b>';
    return texte;
  }

  App.entity('engins', {
    singular: 'Engin',
    printTitle: 'Parc d’engins',
    sortKey: 'nom',
    sortDir: 1,
    cols: [
      {
        k: 'nom', l: 'Engin',
        render: function (r) {
          const sous = [r.marque, r.modele].filter(Boolean).join(' ') || r.immatriculation || '';
          return '<strong>' + esc(r.nom || '—') + '</strong>' +
            (sous ? '<div class="sub">' + esc(sous) + '</div>' : '');
        },
        sortValue: function (r) { return r.nom || ''; }
      },
      { k: 'type', l: 'Type' },
      {
        k: 'chantierId', l: 'Chantier',
        render: function (r) {
          return r.chantierId ? esc(App.chantierLabel(r.chantierId)) : '<span class="muted">Non affecté</span>';
        },
        sortValue: function (r) { return r.chantierId ? App.chantierLabel(r.chantierId) : ''; }
      },
      { k: 'statut', l: 'Statut', type: 'badge' },
      { k: 'responsable', l: 'Responsable' },
      {
        k: 'heures', l: 'Heures', align: 'right',
        render: function (r) { return n(r.heures) ? esc(num(r.heures)) + ' h' : '<span class="muted">—</span>'; }
      },
      { k: 'prochaineVisite', l: 'Prochaine visite', type: 'date', render: visiteHTML },
      {
        k: 'coutJournalier', l: 'Coût / jour', align: 'right', type: 'money',
        render: function (r) { return n(r.coutJournalier) ? esc(money(r.coutJournalier)) : '<span class="muted">—</span>'; }
      }
    ],
    fields: [
      { k: 'nom', l: 'Désignation de l’engin', full: true, required: true, placeholder: 'Ex. Pelle mécanique CAT 320' },
      { k: 'type', l: 'Type d’engin', type: 'select', options: TYPES },
      { k: 'marque', l: 'Marque', placeholder: 'Caterpillar, Haulotte…' },
      { k: 'modele', l: 'Modèle' },
      { k: 'immatriculation', l: 'Immatriculation / n° de série' },
      { k: 'chantierId', l: 'Chantier d’affectation', type: 'select', ref: 'chantiers' },
      { k: 'statut', l: 'Statut', type: 'select', options: STATUTS },
      { k: 'responsable', l: 'Responsable / conducteur' },
      { k: 'dateAchat', l: 'Date d’achat / mise en service', type: 'date' },
      { k: 'heures', l: 'Heures de fonctionnement', type: 'number', min: 0, step: '1' },
      { k: 'carburant', l: 'Énergie', type: 'select', options: ENERGIES },
      { k: 'coutJournalier', l: 'Coût journalier', type: 'number', min: 0, step: '0.01', hint: 'Coût d’utilisation par journée.' },
      { k: 'dateControle', l: 'Dernier contrôle', type: 'date' },
      { k: 'prochaineVisite', l: 'Prochaine visite / échéance', type: 'date' },
      { k: 'assurance', l: 'Assurance / contrat d’entretien' },
      { k: 'notes', l: 'Notes et suivi d’entretien', type: 'textarea', full: true, rows: 3, placeholder: 'Interventions, pannes, renouvellements…' }
    ],
    defaultRow: function () {
      return {
        statut: 'Disponible',
        carburant: 'Gazole',
        chantierId: App.state.chantierId !== 'all' ? App.state.chantierId : ''
      };
    },
    rowActions: function (r) {
      return [{
        icon: 'print',
        label: 'Imprimer la fiche',
        fn: function () { App.printEngin(r.id); }
      }];
    }
  });

  App.view('engins', {
    title: 'Gestion des engins',
    subtitle: 'Parc de matériel : affectation, disponibilité, heures et visites de contrôle',
    newLabel: 'Nouvel engin',
    onNew: function () { App.openEntity('engins'); },
    render: function (root) {
      const rows = App.db.get('engins') || [];
      const enService = rows.filter(function (r) { return r.statut === 'En service'; }).length;
      const indisponibles = rows.filter(function (r) {
        return r.statut === 'En panne' || r.statut === 'En maintenance';
      }).length;
      const visites = rows.filter(function (r) {
        const j = datesVisite(r);
        return j != null && j <= 30;
      }).length;

      const bar = el('div');
      bar.innerHTML = '<div class="kpi-grid four">' +
        App.kpi('Engins en parc', num(rows.length), 'matériel enregistré', 'hammer', 'blue') +
        App.kpi('En service', num(enService), 'actuellement mobilisés', 'check', 'green') +
        App.kpi('Indisponibles', num(indisponibles), 'en panne ou maintenance', 'warn', 'red') +
        App.kpi('Visites à prévoir', num(visites), 'échéance à 30 jours', 'calendar', 'amber') +
        '</div>';
      root.appendChild(bar);

      App.entityList(root, 'engins', {
        newLabel: 'Nouvel engin',
        extraButtons: [{
          icon: 'print',
          label: 'Imprimer le parc',
          onClick: function () { App.printEngins(); }
        }]
      });
    }
  });
})();
