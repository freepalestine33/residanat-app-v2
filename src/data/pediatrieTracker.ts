export interface PediatrieTopic {
  number: number;
  title: string;
}

export interface PediatrieSubfolder {
  name: string;
  topics: PediatrieTopic[];
}

export const PEDIATRIE_MODULE_ID = 'builtin-pediatrie';

export const pediatrieTracker: PediatrieSubfolder[] = [
  {
    name: 'NÉONATALOGIE',
    topics: [
      { number: 1, title: 'Infection néonatale' },
      { number: 2, title: 'Prématurité/RCIU' },
      { number: 3, title: 'Ictère néonatal' },
      { number: 4, title: 'Cyanose néonatale' },
      { number: 5, title: 'Troubles d’adaptation extra utérine' },
      { number: 6, title: 'Détresse respiratoire néonatale' },
      { number: 7, title: 'ARC : Examen du nouveau né' },
    ],
  },
  {
    name: 'DÉVELOPPEMENT',
    topics: [
      { number: 8, title: 'DPM psychomoteur' },
      { number: 9, title: 'Dépistage et prévention' },
      { number: 10, title: 'Puberté normale et pathologique' },
      { number: 11, title: 'Alimentation et besoins nutritionnels' },
      { number: 12, title: 'Dyspnée aigue et chronique' },
      { number: 13, title: 'Arc : retard de croissance' },
    ],
  },
  {
    name: 'GÉNÉTIQUE/ONCOLOGIE',
    topics: [
      { number: 14, title: 'Conseil génétique/diagnostic prénatal' },
      { number: 15, title: 'Tumeurs abdominales et thoraciques' },
    ],
  },
  {
    name: 'CARDIOLOGIE',
    topics: [
      { number: 16, title: 'Arrêt cardio respiratoire' },
      { number: 17, title: 'Malaise grave du nourrisson' },
      { number: 18, title: 'États de choc' },
      { number: 19, title: 'Arc : souffle cardiaque' },
    ],
  },
  {
    name: 'NÉPHROLOGIE',
    topics: [
      { number: 20, title: 'Infections urinaires' },
      { number: 21, title: 'Énurésie/dysurie' },
      { number: 22, title: 'Pathologie génito-scrotale' },
      { number: 23, title: 'Protéinurie et syndrome néphrotique' },
    ],
  },
  {
    name: 'INFECTIOLOGIE',
    topics: [
      { number: 24, title: 'Les vaccinations de l’enfant' },
      { number: 25, title: 'Syndrome post streptococcique' },
      { number: 26, title: 'Éruptions fébriles de l’enfant' },
      { number: 27, title: 'Méningites/méningoencéphalites' },
    ],
  },
  {
    name: 'HÉMATOLOGIE',
    topics: [
      { number: 28, title: 'Les anémies' },
      { number: 29, title: 'Syndrome hémorragique' },
    ],
  },
  {
    name: 'CHIRURGIE',
    topics: [
      { number: 30, title: 'Syndrome douloureux pelvien' },
      { number: 31, title: 'Diagnostic d’une péritonite aigue' },
    ],
  },
  {
    name: 'GASTROLOGIE',
    topics: [
      { number: 32, title: 'Douleurs abdominales' },
      { number: 33, title: 'Constipation/encoprésie' },
      { number: 34, title: 'Diarrhées aigues' },
      { number: 35, title: 'Diarrhées chroniques' },
      { number: 36, title: 'Déshydratation' },
      { number: 37, title: 'Vomissements (RGO, SHP ...)' },
    ],
  },
  {
    name: 'PNEUMOLOGIE',
    topics: [
      { number: 38, title: 'Détresse respiratoire aigue' },
      { number: 39, title: 'Asthme de l’enfant et nourrisson' },
      { number: 40, title: 'Infections respiratoire hautes' },
      { number: 41, title: 'Infections respiratoires basses' },
      { number: 42, title: 'Tuberculose' },
    ],
  },
  {
    name: 'ENDOCRINOLOGIE',
    topics: [
      { number: 43, title: 'Diabète type 1 et 2' },
      { number: 44, title: 'Complications aigues du diabète' },
      { number: 45, title: 'Obésité de l’enfant' },
      { number: 46, title: 'Dysthyroïdies : hypo/hyperthyroïdie' },
    ],
  },
  {
    name: 'NEUROLOGIE',
    topics: [
      { number: 47, title: 'Convulsions/épilepsie' },
      { number: 48, title: 'Comas non traumatique chez l’enfant' },
    ],
  },
  {
    name: 'RHUMATOLOGIE',
    topics: [
      { number: 49, title: 'Arthrite juvénile idiopathique' },
      { number: 50, title: 'Rachitisme commun carentiel' },
    ],
  },
];
