/**
 * =============================================================================
 * French, Part Names
 * =============================================================================
 *
 * The French names of the parts of the ready structures. Kept apart from the
 * words of the editor, which they are part of.
 */

export const PARTS_IN_FRENCH: Record<string, string> = {
  // Common to several structures
  "Plinth": "Socle", "Gold line": "Filet doré", "Plinth top": "Dessus du socle", "Steps": "Marches", "Finial": "Épi de faîtage",
  "Lamp": "Lampe", "Lamp post": "Lampadaire", "Trunk": "Tronc", "Tree": "Arbre", "Visitor": "Visiteur", "Tower": "Tour",
  "Bell": "Cloche", "Emblem": "Emblème", "Hub": "Moyeu", "Axle": "Axe", "Bridge": "Pont", "Beacon": "Balise", "Antenna": "Antenne",
  "Handrail": "Main courante", "Ladder": "Échelle", "Base": "Base", "Frame": "Châssis", "Square": "Place",
  // Cathedral
  "Nave": "Nef", "Aisles": "Bas-côtés", "Roof": "Toit", "Ridge": "Faîte", "Ridge crest": "Crête de toit", "Aisle roof": "Toit de bas-côté",
  "Window": "Fenêtre", "Window frame": "Encadrement", "Mullion": "Meneau", "Aisle rail": "Balustrade", "Buttress": "Contrefort",
  "Buttress slope": "Glacis de contrefort", "Pinnacle": "Pinacle", "Flying buttress": "Arc-boutant", "Gargoyle": "Gargouille",
  "Transept": "Transept", "Rose glass": "Vitrail de rosace", "Rose window": "Rosace", "Rose heart": "Cœur de rosace", "Tracery": "Remplage",
  "Rose petal": "Pétale de rosace", "Portal": "Portail", "Door": "Porte", "Door post": "Trumeau", "Corner pier": "Pilier d’angle",
  "Lantern base": "Base du lanternon", "Lantern column": "Colonne du lanternon", "Lantern floor": "Plancher du lanternon",
  "Lantern spire": "Flèche du lanternon", "Spire band": "Bague de flèche", "Cross": "Croix", "Apse": "Abside", "Apse roof": "Toit de l’abside",
  "Ambulatory": "Déambulatoire", "Cornice": "Corniche", "Ambulatory roof": "Toit du déambulatoire", "Chapel": "Chapelle",
  "Chapel roof": "Toit de chapelle", "Belfry opening": "Baie du clocher", "Louvre": "Abat-son", "Blind arcade": "Arcade aveugle",
  "Spire base": "Base de flèche", "Spire": "Flèche", "Crocket": "Crochet de flèche", "Dormer": "Lucarne", "Statue": "Statue",
  "Pedestal": "Piédestal", "Gallery": "Galerie", "King": "Roi", "Open gallery": "Galerie ajourée", "Gable": "Gâble", "Paving": "Dallage",
  // Locomotive
  "Ballast": "Ballast", "Sleeper": "Traverse", "Bolt": "Boulon", "Rail": "Rail", "Wheel rim": "Jante", "Tire": "Bandage", "Flange": "Boudin de roue",
  "Spoke": "Rayon", "Balance weight": "Contrepoids", "Crank pin": "Maneton", "Rod eye": "Œil de bielle", "Coupling rod": "Bielle d’accouplement",
  "Rod groove": "Gorge de bielle", "Main rod": "Bielle motrice", "Crosshead": "Crosse", "Slide bar": "Glissière", "Piston rod": "Tige de piston",
  "Steam cylinder": "Cylindre à vapeur", "Cylinder cover": "Couvercle de cylindre", "Rivet": "Rivet", "Valve chest": "Boîte à vapeur",
  "Valve rod": "Tige de tiroir", "Brake hanger": "Bras de frein", "Brake shoe": "Sabot de frein", "Boiler": "Chaudière",
  "Boiler band": "Cerclage de chaudière", "Firebox": "Foyer", "Smokebox": "Boîte à fumée", "Smokebox ring": "Cerclage de boîte à fumée",
  "Smokebox door": "Porte de boîte à fumée", "Door ring": "Cercle de porte", "Door handle": "Poignée de porte", "Hinge": "Charnière",
  "Chimney": "Cheminée", "Chimney foot": "Pied de cheminée", "Chimney top": "Évasement de cheminée", "Chimney lip": "Bord de cheminée",
  "Dome foot": "Pied de dôme", "Steam dome": "Dôme de vapeur", "Safety valve": "Soupape de sûreté", "Whistle": "Sifflet",
  "Bell frame": "Support de cloche", "Bell clapper": "Battant de cloche", "Lamp shelf": "Console de phare", "Headlamp": "Phare",
  "Lamp ring": "Cercle de phare", "Lamp glass": "Verre de phare", "Lamp chimney": "Évent de phare", "Handrail post": "Support de main courante",
  "Pipe": "Tuyau", "Pipe joint": "Raccord", "Steam pipe": "Tuyau de vapeur", "Running board": "Tablier", "Board edge": "Bord du tablier",
  "Bracket": "Équerre", "Air pump": "Pompe à air", "Cooling fin": "Ailette", "Cab floor": "Plancher de cabine", "Cab side": "Flanc de cabine",
  "Cab post": "Montant de cabine", "Cab stripe": "Filet de cabine", "Number plate": "Plaque", "Number": "Chiffre", "Step": "Marchepied",
  "Cab front": "Avant de cabine", "Cab roof": "Toit de cabine", "Roof edge": "Bord du toit", "Roof hatch": "Trappe de toit",
  "Fire door": "Porte du foyer", "Fire": "Feu", "Gauge": "Manomètre", "Regulator": "Régulateur", "Driver": "Mécanicien",
  "Buffer beam": "Traverse de tamponnement", "Buffer": "Tampon", "Coupling": "Attelage", "Cowcatcher": "Chasse-pierres",
  "Tender frame": "Châssis du tender", "Tender": "Tender", "Tender edge": "Bord du tender", "Tender stripe": "Filet du tender", "Coal": "Charbon",
  "Bogie": "Bogie", "Axle box": "Boîte d’essieu", "Spring": "Ressort", "Steam": "Vapeur", "Signal foot": "Pied du signal",
  "Signal post": "Mât du signal", "Signal arm": "Bras du signal", "Signal light": "Feu du signal",
  // Clock
  "Gem": "Gemme", "Clock frame": "Cadre de l’horloge", "Frame edge": "Bord du cadre", "Screw head": "Tête de vis", "Screw slot": "Fente de vis",
  "Column foot": "Pied de colonne", "Twisted column": "Colonne torse", "Capital": "Chapiteau", "Bell stand": "Socle de cloche",
  "Bell post": "Axe de cloche", "Bell rim": "Bord de cloche", "Hammer": "Marteau", "Dial": "Cadran", "Dial edge": "Lunette", "Minute": "Minute",
  "Numeral": "Chiffre romain", "Hour hand": "Aiguille des heures", "Minute hand": "Aiguille des minutes", "Second hand": "Trotteuse",
  "Hand axle": "Axe des aiguilles", "Hand cap": "Cache des aiguilles", "Center pinion": "Pignon de centre", "Barrel wheel": "Roue de barillet",
  "Wheel spoke": "Bras de roue", "Jewel setting": "Chaton", "Jewel": "Rubis", "Center wheel": "Roue de centre", "Third pinion": "Pignon de moyenne",
  "Third wheel": "Roue de moyenne", "Fourth pinion": "Pignon de seconde", "Fourth wheel": "Roue de seconde", "Escape pinion": "Pignon d’échappement",
  "Escape wheel": "Roue d’échappement", "Setting ring": "Couronne de mise à l’heure", "Setting wheel": "Renvoi", "Balance wheel": "Balancier",
  "Balance arm": "Bras du balancier", "Hairspring": "Spiral", "Pendulum rod": "Tige du pendule", "Anchor axle": "Axe de l’ancre", "Anchor": "Ancre", "Pallet": "Palette", "Pendulum bar": "Barrette du pendule",
  "Pendulum bob": "Lentille du pendule", "Pendulum ring": "Cercle du pendule", "Key": "Clé",
  // City
  "Island": "Île", "Island edge": "Bord de l’île", "Rock": "Roche", "Crystal": "Cristal", "Lifting ring": "Anneau de sustentation", "Canal": "Canal",
  "Road": "Route", "Road mark": "Marquage", "Facade fin": "Ailette de façade", "Great tower": "Grande tour", "Lit ring": "Anneau lumineux",
  "Observatory": "Observatoire", "Observatory window": "Baie de l’observatoire", "Great dome": "Grand dôme", "Dome lamp": "Lampe du dôme",
  "Great mast": "Grand mât", "Mast ring": "Anneau du mât", "Lit floor": "Étage éclairé", "Terrace": "Terrasse", "Garden dome": "Serre",
  "Dome rib": "Nervure de la serre", "Tower top": "Sommet de tour", "Sky bridge": "Passerelle", "Twisted tower": "Tour torsadée",
  "Landing pad": "Aire d’atterrissage", "Landing circle": "Cercle d’atterrissage", "Pylon": "Pylône", "Train": "Train",
  "Train window": "Vitre du train", "Train stripe": "Filet du train", "Pier": "Jetée", "Pier foot": "Pied de jetée", "Ship": "Vaisseau",
  "Ship cabin": "Cabine du vaisseau", "Ship wing": "Aile du vaisseau", "Ship engine": "Moteur du vaisseau", "Ship light": "Feu du vaisseau",
  "Ship tail": "Dérive du vaisseau",
  // Launch pad and moon station
  "Foundation": "Fondation", "Launch deck": "Table de lancement", "Engine bell": "Tuyère", "Core stage": "Étage principal",
  "Mission band": "Bande de mission", "Nose cone": "Ogive", "Booster": "Propulseur", "Fin": "Aileron", "Gantry leg": "Pied du portique",
  "Gantry platform": "Plateforme du portique", "Service arm": "Bras de service", "Fuel tank": "Réservoir", "Terrain tile": "Dalle de terrain",
  "Habitat module": "Module d’habitation", "Habitat collar": "Collier du module", "Habitat plinth": "Socle du module", "Porthole": "Hublot",
  "Airlock": "Sas", "Airlock steps": "Marches du sas", "Antenna mast": "Mât d’antenne", "High-gain antenna": "Antenne à grand gain",
  "Laboratory": "Laboratoire", "Laboratory stripe": "Filet du laboratoire", "Solar boom": "Bras solaire", "Solar wing frame": "Cadre d’aile solaire",
  "Solar cell": "Cellule solaire",
};
