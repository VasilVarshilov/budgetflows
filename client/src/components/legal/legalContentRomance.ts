import type { LocaleLegalBundle } from "./legalTypes";

export const LEGAL_BUNDLES_ROMANCE: Record<"es" | "fr" | "it" | "pt", LocaleLegalBundle> = {
  es: {
    privacy: {
      title: "Política de Privacidad",
      subtitle: "Budget Force 365 — Finanzas personales gratuitas, inventario del hogar y sincronización",
      effectiveLabel: "Fecha de revisión / publicación",
      versionLabel: "Versión",
      placeholderBanner:
        "Aviso del operador: Budget Force 365 es operado por una persona física (Vasil Varshilov, Bulgaria, UE; no existe empresa registrada). Los campos [PLACEHOLDER: ...] señalan detalles operativos pendientes (como región de base de datos Supabase, dirección postal opcional y plazo exacto de logs) para confirmar antes de su aprobación formal.",
      sections: [
        {
          id: "controller",
          heading: "1. Responsable del Tratamiento y Contacto",
          paragraphs: [
            "Budget Force 365 es operado por Vasil Varshilov como Persona Física / Operador Individual ubicado en Bulgaria, Unión Europea. Actualmente no existe ninguna sociedad mercantil, NIF ni número de IVA registrado.",
            "Para consultas de privacidad o derechos RGPD escriba a vasil.varshilov13@gmail.com. Dirección postal formal (si aplica): [PLACEHOLDER: Dirección de correspondencia, Bulgaria, UE]. Delegado de Protección de Datos (DPD): No aplicable (operador individual; contacto directo en vasil.varshilov13@gmail.com).",
          ],
        },
        {
          id: "scope",
          heading: "2. Alcance y Arquitectura del Servicio",
          paragraphs: [
            "Esta política describe cómo tratamos sus datos al usar la aplicación gratuita en GitHub Pages, iniciar sesión con Supabase Auth (correo o Google Login), sincronizar con Supabase PostgreSQL y Cloud Storage, conectar opcionalmente Google Drive, escanear recibos con Cloudflare Worker (`budgetflows`) y Google Gemini API, o abrir opcionalmente el enlace externo de Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categorías de Datos Tratados",
          paragraphs: ["Solo tratamos los datos necesarios para las funciones que usted utiliza:"],
          bullets: [
            "Datos de cuenta: Correo electrónico, nombre visible, proveedor de acceso (contraseña o Google OAuth), rol interno y versión/fecha de aceptación de los Términos.",
            "Datos financieros: Presupuestos, ingresos, gastos, ahorros, reglas recurrentes, listas de compra, cálculos eléctricos y notificaciones.",
            "Inventario del Hogar: Artículos, estancias, categorías, compras, garantías y fotos en Supabase Cloud Storage.",
            "Recibos, OCR e IA: Imágenes subidas, texto/artículos extraídos, consultas IA e identificadores temporales (`request_id`) para límites técnicos e idempotencia.",
            "Almacenamiento local y seguridad: `localStorage` y `sessionStorage` para caché sin conexión/preferencias, contadores de uso y registros transitorios de seguridad/tasa en Supabase y Cloudflare Worker.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Finalidades y Bases Jurídicas (RGPD)",
          paragraphs: ["Conforme al Art. 6.1 del RGPD tratamos sus datos sobre las siguientes bases:"],
          bullets: [
            "Prestación del servicio (Art. 6.1.b): Inicio de sesión, Google Login, sincronización en Supabase, cálculos financieros, Inventario, IA y escaneo OCR.",
            "Consentimiento (Art. 6.1.a): Conexión opcional de Google Drive (`appDataFolder`) y aceptación de los Términos.",
            "Interés legítimo (Art. 6.1.f): Protección del Worker OCR frente a abusos, límites técnicos de uso, límites de tasa y registros de seguridad/eliminación sin datos personales.",
            "Obligación legal (Art. 6.1.c): Cumplimiento de la legislación aplicable de Bulgaria y la Unión Europea.",
          ],
        },
        {
          id: "processors",
          heading: "5. Proveedores de Infraestructura y Enlace Externo Revolut",
          paragraphs: ["No vendemos sus datos. Trabajamos únicamente con proveedores técnicos esenciales:"],
          bullets: [
            "GitHub Pages: Alojamiento estático de la aplicación web.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Cuentas, datos protegidos por RLS, contadores de uso, logs de seguridad y archivos.",
            "Cloudflare Worker (`budgetflows`): Valida JWT de Supabase, verifica límites técnicos OCR y envía solicitudes a Google Gemini sin exponer claves en el navegador.",
            "Google Gemini API: Procesa imágenes de recibos y consultas IA enviadas por usted para devolver resultados estructurados.",
            "Google Drive API (Opcional): Guarda copias de seguridad exclusivamente en la carpeta oculta `appDataFolder` de su Google Drive.",
            "Revolut (Apoyo Voluntario Opcional): El apoyo financiero voluntario mediante Revolut (`revolut.me/vasilvarshilov`) es opcional. Al abrir el enlace o escanear el código QR sale de Budget Force 365 hacia Revolut, que trata los datos de pago según sus propias políticas. Budget Force 365 no recopila ni almacena tarjetas ni credenciales bancarias y no realiza afirmaciones sobre qué datos de pago pueda recibir el destinatario.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Sin Rastreadores Publicitarios",
          paragraphs: [
            "Budget Force 365 no incluye Google Analytics, Meta Pixel, Mixpanel ni SDKs publicitarios o cookies de seguimiento entre sitios.",
            "`localStorage` y `sessionStorage` se usan solo para caché sin conexión, preferencias y continuidad de sesión.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Transferencias Internacionales",
          paragraphs: [
            "Los datos pueden tratarse en la región Supabase [PLACEHOLDER: Región de base de datos], la red global de Cloudflare y Google APIs bajo Cláusulas Contractuales Tipo (SCC) o mecanismos de adecuación.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservación y Eliminación",
          paragraphs: [
            "Sus registros activos permanecen hasta que los elimine o borre su cuenta en `Ajustes → Cuenta y eliminación`.",
            "Al eliminar la cuenta se borran de Supabase su perfil, presupuestos, movimientos, inventario, fotos y contadores. Solo se conservan registros de auditoría anonimizados y un hash SHA-256 irreversible sin datos personales.",
            "Los registros técnicos transitorios en Cloudflare y Supabase siguen las políticas operativas del proveedor ([PLACEHOLDER: Plazo exacto de retención de logs si se especifica]).",
            "Las copias en su Google Drive (`appDataFolder`) permanecen bajo su control exclusivo y no se borran automáticamente.",
          ],
        },
        {
          id: "rights",
          heading: "9. Sus Derechos",
          paragraphs: [
            "Puede acceder, rectificar, exportar (JSON/CSV), limitar, oponerse, retirar consentimientos y eliminar su cuenta en `Ajustes → Cuenta y eliminación` escribiendo también a vasil.varshilov13@gmail.com.",
            "Autoridad de control: Comisión de Protección de Datos Personales de Bulgaria (CPDP) o su autoridad local ([PLACEHOLDER: Enlace de autoridad de control]).",
          ],
        },
        {
          id: "children",
          heading: "10. Menores de Edad",
          paragraphs: ["Servicio destinado a mayores de 18 años (o edad mínima de 16 años bajo RGPD)."],
        },
        {
          id: "security",
          heading: "11. Seguridad",
          paragraphs: [
            "Aplicamos HTTPS, Row-Level Security (RLS) en PostgreSQL, validación JWT en cada solicitud OCR, límites técnicos y reautenticación obligatoria antes de eliminar la cuenta.",
          ],
        },
        {
          id: "changes",
          heading: "12. Cambios en la Política",
          paragraphs: [
            "Las actualizaciones modifican la versión y fecha mostradas en la aplicación ([PLACEHOLDER: Fecha oficial de aprobación si se republica]).",
          ],
        },
      ],
    },
    terms: {
      title: "Términos de Servicio",
      subtitle: "Budget Force 365 — Edición Comunitaria Gratuita y Apoyo Voluntario",
      effectiveLabel: "Fecha de revisión / publicación",
      versionLabel: "Versión",
      placeholderBanner:
        "Aviso del operador: Budget Force 365 se ofrece actualmente de forma gratuita por Vasil Varshilov (persona física, Bulgaria, UE). Los campos [PLACEHOLDER: ...] señalan detalles formales pendientes (dirección postal opcional y ciudad judicial en Bulgaria).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Aceptación",
          paragraphs: [
            "Al crear una cuenta, marcar la casilla de aceptación o continuar usando Budget Force 365, acepta estos Términos (Versión 2.0-community) y reconoce la Política de Privacidad.",
            "Operador: Vasil Varshilov (Persona Física / Individual), Bulgaria, Unión Europea. Correo: vasil.varshilov13@gmail.com. No existe empresa registrada. Dirección postal (si procede): [PLACEHOLDER: Dirección de correspondencia, Bulgaria, UE].",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Capacidad Legal",
          paragraphs: ["Debe tener al menos 18 años o la mayoría de edad legal en su país."],
        },
        {
          id: "no-advice",
          heading: "3. Sin Asesoramiento Financiero, Fiscal ni Legal",
          paragraphs: [
            "Budget Force 365 es únicamente una herramienta organizativa. Los cálculos, resultados OCR y respuestas de IA no constituyen asesoramiento financiero, contable, fiscal ni legal.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Seguridad de Cuenta",
          paragraphs: ["Usted es responsable de sus credenciales y sesión de Google. Notifique accesos no autorizados a vasil.varshilov13@gmail.com."],
        },
        {
          id: "free-service",
          heading: "5. Servicio Gratuito y Funciones Incluidas",
          paragraphs: [
            "Budget Force 365 se ofrece actualmente de forma gratuita.",
            "Todas las funciones de la aplicación están disponibles sin pago obligatorio, sujetas a límites técnicos razonables de recursos: presupuestos, gastos, ingresos, ahorros, calendario y análisis, sincronización Supabase, Inventario del Hogar e IA, Chat IA, importación/exportación de archivos, copia en Google Drive (`appDataFolder`) y escaneo OCR de recibos con Gemini.",
          ],
          bullets: [
            "No existen pagos obligatorios, compras de suscripciones, renovaciones automáticas ni desbloqueos de pago.",
            "Cualquier servicio comercial futuro requeriría aviso previo y nuevos Términos, sin cobros retroactivos.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Apoyo Financiero Voluntario (Revolut)",
          paragraphs: [
            "El modal opcional «¡Apóyame!» enlaza con Revolut (`revolut.me/vasilvarshilov`) para quienes deseen contribuir voluntariamente al desarrollo y mantenimiento.",
          ],
          bullets: [
            "El apoyo es opcional y no es necesario para usar ninguna función.",
            "No es recurrente por defecto ni crea suscripciones u obligaciones de pago automático.",
            "No desbloquea funciones, no aumenta cuotas OCR o de IA ni otorga prioridad.",
            "Es un apoyo financiero voluntario, no una donación benéfica deducible de impuestos.",
            "No garantiza funciones futuras ni disponibilidad ininterrumpida.",
            "Abrir Revolut le lleva a una plataforma externa sujeta a las condiciones de Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Límites Técnicos de Recursos y OCR",
          paragraphs: [
            "El escaneo de recibos con Gemini (y las salvaguardas globales diarias/mensuales) puede estar sujeto a límites técnicos de uso, como topes mensuales por cuenta y protecciones globales.",
            "Estos límites protegen la disponibilidad del servicio y evitan un consumo excesivo de API; no son restricciones comerciales de suscripción.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Limitaciones de OCR e IA",
          paragraphs: ["Verifique siempre los importes extraídos automáticamente antes de guardar."],
        },
        {
          id: "user-data",
          heading: "9. Propiedad de Sus Datos",
          paragraphs: ["Usted conserva la plena titularidad sobre todos sus datos financieros, recibos e inventario."],
        },
        {
          id: "acceptable-use",
          heading: "10. Uso Aceptable",
          paragraphs: ["Se prohíbe eludir JWT, duplicar `request_id` o sobrecargar el Cloudflare Worker."],
        },
        {
          id: "google-drive",
          heading: "11. Copia en Google Drive",
          paragraphs: ["Las copias en `appDataFolder` están sujetas a los términos y espacio de su cuenta Google."],
        },
        {
          id: "termination-user",
          heading: "12. Eliminación por el Usuario",
          paragraphs: ["Puede eliminar su cuenta irreversiblemente en `Ajustes → Cuenta y eliminación` tras reautenticarse. El historial previo de consentimiento se conserva salvo eliminación de la cuenta."],
        },
        {
          id: "termination-operator",
          heading: "13. Suspensión por Abuso",
          paragraphs: ["Podemos suspender cuentas o activar paradas técnicas OCR ante ataques o abuso automatizado."],
        },
        {
          id: "availability",
          heading: "14. Disponibilidad",
          paragraphs: ["Dependemos de GitHub Pages, Supabase, Cloudflare y Google APIs sin garantía SLA."],
        },
        {
          id: "warranty",
          heading: "15. Exclusión de Garantías",
          paragraphs: ["El servicio se ofrece \"TAL CUAL\" y \"SEGÚN DISPONIBILIDAD\" en la máxima medida legal."],
        },
        {
          id: "liability",
          heading: "16. Limitación de Responsabilidad",
          paragraphs: ["Sin responsabilidad del operador individual por pérdidas indirectas, salvo derechos imperativos bajo la ley búlgara y de la UE."],
        },
        {
          id: "governing-law",
          heading: "17. Ley Aplicable y Jurisdicción",
          paragraphs: ["Rigen las leyes de la República de Bulgaria y de la Unión Europea, sin perjuicio de derechos imperativos del consumidor; tribunales competentes: [PLACEHOLDER: Ciudad / Tribunal en Bulgaria]."],
        },
        {
          id: "modifications",
          heading: "18. Modificaciones",
          paragraphs: ["Las actualizaciones usan una nueva versión (`2.0-community` o posterior) sin sobrescribir consentimientos anteriores."],
        },
        {
          id: "contact",
          heading: "19. Contacto Legal",
          paragraphs: ["Escriba a Vasil Varshilov a vasil.varshilov13@gmail.com (Bulgaria, UE; dirección postal si aplica: [PLACEHOLDER: Dirección postal])."],
        },
      ],
    },
  },
  fr: {
    privacy: {
      title: "Politique de Confidentialité",
      subtitle: "Budget Force 365 — Finances personnelles gratuites, inventaire et synchro cloud",
      effectiveLabel: "Date de révision / publication",
      versionLabel: "Version",
      placeholderBanner:
        "Mention Opérateur : Budget Force 365 est exploité par une personne physique (Vasil Varshilov, Bulgarie, UE ; aucune société enregistrée). Les mentions [PLACEHOLDER: ...] indiquent les détails techniques/formels restants (région Supabase, adresse postale optionnelle et durée exacte des journaux) à valider avant approbation finale.",
      sections: [
        {
          id: "controller",
          heading: "1. Responsable de Traitement et Contact",
          paragraphs: [
            "Budget Force 365 est exploité par Vasil Varshilov, agissant en tant que Personne Physique / Opérateur Individuel basé en Bulgarie, Union européenne. Aucune société commerciale ni numéro de TVA n'existe actuellement.",
            "Contact confidentialité / RGPD : vasil.varshilov13@gmail.com. Adresse postale (si requise) : [PLACEHOLDER: Adresse de correspondance, Bulgarie, UE]. DPO : Non applicable (opérateur individuel ; contact direct à vasil.varshilov13@gmail.com).",
          ],
        },
        {
          id: "scope",
          heading: "2. Périmètre et Architecture",
          paragraphs: [
            "Cette politique décrit le traitement de vos données sur l'application gratuite hébergée sur GitHub Pages, l'authentification Supabase Auth (e-mail ou Google Login), Supabase PostgreSQL/Cloud Storage, la sauvegarde Google Drive optionnelle, l'OCR via Cloudflare Worker (`budgetflows`) et Google Gemini API, ainsi que le lien externe optionnel Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Données Traitées",
          paragraphs: ["Nous traitons uniquement les données nécessaires aux fonctionnalités activées :"],
          bullets: [
            "Compte : E-mail, nom affiché, méthode de connexion (mot de passe ou Google OAuth), rôle interne et version/horodatage d'acceptation des Conditions.",
            "Finances : Budgets, revenus, dépenses, épargne, récurrences, listes de courses, estimations électriques et notifications.",
            "Inventaire Domestique : Articles, pièces, catégories, achats, garanties et photos dans Supabase Cloud Storage.",
            "Reçus, OCR & IA : Photos envoyées, articles extraits, requêtes IA et identifiants `request_id` pour les limites techniques et l'idempotence.",
            "Stockage local & sécurité : `localStorage`/`sessionStorage` pour le cache hors ligne et préférences, compteurs d'usage et journaux transitoires de sécurité dans Supabase et Cloudflare Worker.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Finalités et Bases Légales (RGPD)",
          paragraphs: ["Traitements fondés sur l'article 6(1) du RGPD :"],
          bullets: [
            "Fourniture du service (art. 6(1)(b)) : Connexion, Google Login, synchronisation Supabase, calculs, inventaire, IA et scans OCR.",
            "Consentement (art. 6(1)(a)) : Connexion optionnelle à Google Drive (`appDataFolder`) et acceptation des Conditions.",
            "Intérêt légitime (art. 6(1)(f)) : Sécurisation du Worker OCR, limites techniques et de débit, et empreintes anonymes de suppression.",
            "Obligation légale (art. 6(1)(c)) : Conformité au droit bulgare et européen applicable.",
          ],
        },
        {
          id: "processors",
          heading: "5. Sous-traitants Techniques & Lien Externe Revolut",
          paragraphs: ["Aucune vente de données. Fournisseurs utilisés :"],
          bullets: [
            "GitHub Pages : Hébergement statique.",
            "Supabase (Auth, PostgreSQL, Cloud Storage) : Comptes, données RLS, compteurs, journaux de sécurité et pièces jointes.",
            "Cloudflare Worker (`budgetflows`) : Vérifie les JWT Supabase, applique les limites techniques OCR et transmet les reçus à Google Gemini sans exposer de clé API dans le navigateur.",
            "Google Gemini API : Extraction structurée de reçus et requêtes IA.",
            "Google Drive API (Optionnel) : Sauvegarde exclusivement dans le dossier caché `appDataFolder` de votre Google Drive.",
            "Revolut (Soutien Volontaire Optionnel) : Le soutien financier volontaire via Revolut (`revolut.me/vasilvarshilov`) est facultatif. En cliquant sur le lien ou en scannant le QR code, vous quittez Budget Force 365 pour Revolut, qui traite le paiement selon sa propre politique. Budget Force 365 ne collecte ni ne stocke aucune donnée bancaire ou de carte.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Aucun Traceur Publicitaire",
          paragraphs: [
            "Budget Force 365 n'inclut aucun Google Analytics, Meta Pixel, Mixpanel ni SDK publicitaire.",
            "`localStorage` et `sessionStorage` servent uniquement au cache hors ligne, aux préférences et à la continuité de session.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Transferts Internationaux",
          paragraphs: [
            "Traitement dans la région Supabase [PLACEHOLDER: Région base de données], via Cloudflare et Google APIs sous Clauses Contractuelles Types (CCT) ou décisions d'adéquation.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservation et Suppression",
          paragraphs: [
            "Les données actives restent conservées jusqu'à suppression manuelle ou suppression du compte dans `Paramètres → Compte et suppression`.",
            "Lors de la suppression du compte, profil, finances, inventaire, photos et compteurs sont effacés de Supabase ; seuls des journaux anonymisés et un hachage SHA-256 irréversible sont conservés.",
            "Les journaux techniques transitoires suivent les politiques d'exploitation de Cloudflare/Supabase ([PLACEHOLDER: Durée exacte des journaux si définie]).",
            "Les sauvegardes dans votre Google Drive (`appDataFolder`) restent sous votre contrôle exclusif.",
          ],
        },
        {
          id: "rights",
          heading: "9. Vos Droits",
          paragraphs: [
            "Droits d'accès, rectification, export (JSON/CSV), limitation, opposition et suppression définitive via `Paramètres → Compte et suppression` ou vasil.varshilov13@gmail.com.",
            "Autorité de contrôle : Commission bulgare de protection des données (CPDP) ou votre autorité locale ([PLACEHOLDER: Lien vers l'autorité]).",
          ],
        },
        {
          id: "children",
          heading: "10. Mineurs",
          paragraphs: ["Service réservé aux personnes âgées d'au moins 18 ans (minimum 16 ans sous RGPD)."],
        },
        {
          id: "security",
          heading: "11. Sécurité",
          paragraphs: [
            "Chiffrement HTTPS, politiques RLS PostgreSQL, vérification JWT OCR, limites techniques et ré-authentification obligatoire avant suppression.",
          ],
        },
        {
          id: "changes",
          heading: "12. Modifications",
          paragraphs: ["Toute révision met à jour la version et la date affichées ([PLACEHOLDER: Date d'approbation officielle si révisé])."],
        },
      ],
    },
    terms: {
      title: "Conditions d'Utilisation",
      subtitle: "Budget Force 365 — Édition Communautaire Gratuite et Soutien Volontaire",
      effectiveLabel: "Date de révision / publication",
      versionLabel: "Version",
      placeholderBanner:
        "Avis opérateur : Budget Force 365 est fourni gratuitement par Vasil Varshilov (personne physique, Bulgarie, UE). Les mentions [PLACEHOLDER: ...] signalent les précisions formelles restantes (adresse postale optionnelle et tribunal compétent en Bulgarie).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Acceptation",
          paragraphs: [
            "En créant un compte, en cochant la case d'acceptation ou en utilisant Budget Force 365, vous acceptez ces Conditions (Version 2.0-community) et la Politique de Confidentialité.",
            "Opérateur : Vasil Varshilov (Personne Physique), Bulgarie, Union européenne. Contact : vasil.varshilov13@gmail.com. Aucune société enregistrée. Adresse postale (si requise) : [PLACEHOLDER: Adresse de correspondance, Bulgarie, UE].",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Éligibilité",
          paragraphs: ["Vous devez avoir au moins 18 ans ou la majorité légale applicable."],
        },
        {
          id: "no-advice",
          heading: "3. Absence de Conseil Financier, Fiscal ou Juridique",
          paragraphs: [
            "Budget Force 365 est un outil d'organisation. Les calculs, résultats OCR et réponses IA ne constituent pas un conseil financier, comptable, fiscal ou juridique.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Sécurité du Compte",
          paragraphs: ["Vous êtes responsable de vos identifiants et session Google. Signalez tout accès non autorisé à vasil.varshilov13@gmail.com."],
        },
        {
          id: "free-service",
          heading: "5. Service Gratuit et Fonctionnalités Accessibles",
          paragraphs: [
            "Budget Force 365 est actuellement fourni gratuitement.",
            "Toutes les fonctionnalités sont accessibles sans paiement obligatoire, sous réserve de limites techniques raisonnables : budgets, dépenses, revenus, épargne, calendrier et analyses, synchro Supabase, Inventaire et IA, Chat IA, import/export, sauvegarde Google Drive (`appDataFolder`) et OCR Gemini.",
          ],
          bullets: [
            "Aucun paiement obligatoire, abonnement commercial, renouvellement automatique ou déblocage payant n'est actif.",
            "Toute future offre payante nécessiterait un préavis clair et de nouvelles Conditions sans facturation rétroactive.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Soutien Financier Volontaire (Revolut)",
          paragraphs: [
            "La fenêtre optionnelle « Me soutenir ! » renvoie vers Revolut (`revolut.me/vasilvarshilov`) pour soutenir volontairement le projet.",
          ],
          bullets: [
            "Le soutien est facultatif et non requis pour utiliser l'application.",
            "Il est ponctuel par défaut et ne crée aucun abonnement ni paiement récurrent.",
            "Il n'achète aucune fonctionnalité, n'augmente pas les quotas OCR/IA et n'offre aucun accès prioritaire.",
            "Il constitue un soutien financier volontaire et non un don caritatif déductible d'impôts.",
            "Il ne garantit ni fonctionnalités futures ni disponibilité continue.",
            "L'ouverture de Revolut vous dirige vers un service tiers soumis à ses propres conditions.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Limites Techniques de Ressources et OCR",
          paragraphs: [
            "Le scan de reçus via Gemini (ainsi que les seuils globaux quotidiens/mensuels) peut être soumis à des limites techniques d'utilisation.",
            "Ces limites protègent la disponibilité du service et empêchent une consommation API excessive ; il ne s'agit pas de restrictions d'abonnement commercial.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Limites OCR et IA",
          paragraphs: ["Vérifiez toujours les montants extraits avant validation."],
        },
        {
          id: "user-data",
          heading: "9. Propriété des Données",
          paragraphs: ["Vous conservez l'entière propriété de vos données financières, reçus et inventaires."],
        },
        {
          id: "acceptable-use",
          heading: "10. Usage Acceptable",
          paragraphs: ["Interdiction de contourner les JWT, rejouer des `request_id` ou surcharger le Worker Cloudflare."],
        },
        {
          id: "google-drive",
          heading: "11. Sauvegarde Google Drive",
          paragraphs: ["Le dossier caché `appDataFolder` relève des conditions et du stockage de votre compte Google."],
        },
        {
          id: "termination-user",
          heading: "12. Suppression par l'Utilisateur",
          paragraphs: ["Suppression définitive possible dans `Paramètres → Compte et suppression` après ré-authentification. L'historique d'acceptation existant reste préservé hors suppression de compte."],
        },
        {
          id: "termination-operator",
          heading: "13. Suspension",
          paragraphs: ["Nous pouvons suspendre un compte en cas d'attaque ou d'abus automatisé."],
        },
        {
          id: "availability",
          heading: "14. Disponibilité",
          paragraphs: ["Dépendante de GitHub Pages, Supabase, Cloudflare et Google APIs sans garantie SLA."],
        },
        {
          id: "warranty",
          heading: "15. Exclusion de Garantie",
          paragraphs: ["Service fourni « EN L'ÉTAT » dans la limite légale autorisée."],
        },
        {
          id: "liability",
          heading: "16. Responsabilité",
          paragraphs: ["Aucune responsabilité de l'opérateur individuel pour pertes indirectes, sous réserve des lois impératives bulgares et européennes."],
        },
        {
          id: "governing-law",
          heading: "17. Droit Applicable",
          paragraphs: ["Droit de la République de Bulgarie et droit de l'UE, sans préjudice des règles protectrices impératives du consommateur ; tribunaux : [PLACEHOLDER: Ville / Tribunal en Bulgarie]."],
        },
        {
          id: "modifications",
          heading: "18. Révisions",
          paragraphs: ["Toute révision met à jour la version (`2.0-community` ou ultérieure) sans écraser l'historique existant."],
        },
        {
          id: "contact",
          heading: "19. Contact Légal",
          paragraphs: ["Adressez vos notifications à Vasil Varshilov : vasil.varshilov13@gmail.com (Bulgarie, UE ; adresse postale si applicable : [PLACEHOLDER: Adresse postale])."],
        },
      ],
    },
  },
  it: {
    privacy: {
      title: "Informativa sulla Privacy",
      subtitle: "Budget Force 365 — Finanze personali gratuite, inventario e sincronizzazione cloud",
      effectiveLabel: "Data di revisione / pubblicazione",
      versionLabel: "Versione",
      placeholderBanner:
        "Avviso Titolare: Budget Force 365 è gestito da una persona fisica (Vasil Varshilov, Bulgaria, UE; nessuna società registrata). I campi [PLACEHOLDER: ...] indicano dettagli operativi residui (regione Supabase, indirizzo postale opzionale e durata esatta dei log) da confermare prima dell'approvazione finale.",
      sections: [
        {
          id: "controller",
          heading: "1. Titolare del Trattamento e Contatti",
          paragraphs: [
            "Budget Force 365 è gestito da Vasil Varshilov come Persona Fisica / Operatore Individuale residente in Bulgaria, Unione Europea. Non esiste alcuna società registrata né partita IVA.",
            "Contatto privacy / GDPR: vasil.varshilov13@gmail.com. Indirizzo postale formale (se richiesto): [PLACEHOLDER: Indirizzo di corrispondenza, Bulgaria, UE]. DPO: Non applicabile (operatore individuale; contatto diretto: vasil.varshilov13@gmail.com).",
          ],
        },
        {
          id: "scope",
          heading: "2. Ambito e Architettura",
          paragraphs: [
            "Descrive il trattamento dei dati nell'app gratuita su GitHub Pages, autenticazione Supabase Auth (email o Google Login), sincronizzazione Supabase PostgreSQL/Cloud Storage, backup opzionale Google Drive, OCR via Cloudflare Worker (`budgetflows`) e Google Gemini API, nonché il link esterno opzionale a Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categorie di Dati",
          paragraphs: ["Trattiamo solo i dati necessari alle funzionalità utilizzate:"],
          bullets: [
            "Account: Email, nome visualizzato, metodo di accesso (password o Google OAuth), ruolo interno e data/versione di accettazione dei Termini.",
            "Dati Finanziari: Budget, entrate, spese, risparmi, ricorrenze, liste della spesa, calcoli elettricità e notifiche.",
            "Inventario Domestico: Articoli, stanze, categorie, acquisti, garanzie e foto su Supabase Cloud Storage.",
            "Scontrini, OCR e IA: Immagini caricate, voci estratte, richieste IA e `request_id` per limiti tecnici e idempotenza.",
            "Memoria locale e sicurezza: `localStorage`/`sessionStorage` per cache offline/preferenze, contatori d'uso e log transitori di sicurezza su Supabase e Cloudflare Worker.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Finalità e Basi Giuridiche (GDPR)",
          paragraphs: ["Ai sensi dell'art. 6(1) GDPR:"],
          bullets: [
            "Fornitura del servizio (art. 6(1)(b)): Accesso, Google Login, sincronizzazione cloud, calcoli, inventario, IA e scansioni OCR.",
            "Consenso (art. 6(1)(a)): Collegamento opzionale Google Drive (`appDataFolder`) e accettazione Termini.",
            "Legittimo interesse (art. 6(1)(f)): Sicurezza Worker OCR, limiti tecnici, rate-limiting e tombstone anonimi di cancellazione.",
            "Obbligo legale (art. 6(1)(c)): Adempimenti previsti dal diritto bulgaro ed europeo.",
          ],
        },
        {
          id: "processors",
          heading: "5. Fornitori Infrastrutturali e Link Esterno Revolut",
          paragraphs: ["Nessuna vendita di dati a terzi. Fornitori utilizzati:"],
          bullets: [
            "GitHub Pages: Hosting statico.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Account, dati RLS, contatori, log di sicurezza e file.",
            "Cloudflare Worker (`budgetflows`): Verifica JWT Supabase, limiti tecnici OCR e inoltro sicuro a Google Gemini senza esporre chiavi nel browser.",
            "Google Gemini API: Estrazione dati da scontrini e richieste IA.",
            "Google Drive API (Opzionale): Backup solo nella cartella nascosta `appDataFolder` del tuo Drive.",
            "Revolut (Supporto Volontario Opzionale): Il supporto economico tramite Revolut (`revolut.me/vasilvarshilov`) è facoltativo. Aprendo il link o il QR code esci da Budget Force 365 verso Revolut, che tratta i dati di pagamento secondo le proprie informative; Budget Force 365 non raccoglie né memorizza dati di carte o conti.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Nessun Tracker Pubblicitario",
          paragraphs: [
            "Budget Force 365 non utilizza Google Analytics, Meta Pixel, Mixpanel né SDK pubblicitari.",
            "`localStorage` e `sessionStorage` servono solo per cache offline, preferenze e sessione.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Trasferimenti Internazionali",
          paragraphs: [
            "Trattamento nella regione Supabase [PLACEHOLDER: Regione database], rete Cloudflare e Google APIs tramite Clausole Contrattuali Standard (SCC) o decisioni di adeguatezza.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservazione e Cancellazione",
          paragraphs: [
            "I dati attivi restano fino alla cancellazione manuale o dell'account in `Impostazioni → Account ed eliminazione`.",
            "Con l'eliminazione account vengono rimossi profilo, dati finanziari, inventario, foto e contatori da Supabase; restano solo log anonimi e un hash SHA-256 irreversibile senza dati personali.",
            "I log tecnici transitori seguono le policy operative dei fornitori ([PLACEHOLDER: Durata esatta dei log se definita]).",
            "I backup su Google Drive (`appDataFolder`) restano sotto il tuo controllo esclusivo.",
          ],
        },
        {
          id: "rights",
          heading: "9. Diritti dell'Interessato",
          paragraphs: [
            "Accesso, rettifica, esportazione (JSON/CSV), limitazione, opposizione ed eliminazione permanente in `Impostazioni → Account ed eliminazione` o scrivendo a vasil.varshilov13@gmail.com.",
            "Autorità Garante: Commissione bulgara per la protezione dei dati (CPDP) o Autorità locale ([PLACEHOLDER: Link Garante Privacy]).",
          ],
        },
        {
          id: "children",
          heading: "10. Minori",
          paragraphs: ["Riservato a utenti di età pari o superiore a 18 anni (minimo 16 anni GDPR)."],
        },
        {
          id: "security",
          heading: "11. Sicurezza",
          paragraphs: [
            "HTTPS, PostgreSQL RLS, verifica JWT su ogni richiesta OCR, limiti tecnici e riautenticazione prima della cancellazione account.",
          ],
        },
        {
          id: "changes",
          heading: "12. Aggiornamenti",
          paragraphs: ["Le modifiche aggiornano versione e data indicate nell'app ([PLACEHOLDER: Data di approvazione ufficiale se ripubblicata])."],
        },
      ],
    },
    terms: {
      title: "Termini di Servizio",
      subtitle: "Budget Force 365 — Edizione Community Gratuita e Supporto Volontario",
      effectiveLabel: "Data di revisione / pubblicazione",
      versionLabel: "Versione",
      placeholderBanner:
        "Avviso operatore: Budget Force 365 è offerto gratuitamente da Vasil Varshilov (persona fisica, Bulgaria, UE). I campi [PLACEHOLDER: ...] indicano dettagli formali residui (indirizzo postale opzionale e città del foro competente in Bulgaria).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Accettazione",
          paragraphs: [
            "Registrandoti, selezionando la casella di consenso o continuando a usare Budget Force 365 accetti questi Termini (Versione 2.0-community) e l'Informativa Privacy.",
            "Operatore: Vasil Varshilov (Persona Fisica), Bulgaria, Unione Europea. Email: vasil.varshilov13@gmail.com. Nessuna società registrata. Indirizzo postale (se applicabile): [PLACEHOLDER: Indirizzo di corrispondenza, Bulgaria, UE].",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Idoneità",
          paragraphs: ["È richiesto il compimento dei 18 anni o della maggiore età legale."],
        },
        {
          id: "no-advice",
          heading: "3. Nessuna Consulenza Finanziaria, Fiscale o Legale",
          paragraphs: [
            "Budget Force 365 è uno strumento organizzativo. Calcoli, OCR e risposte IA non costituiscono consulenza finanziaria, fiscale o legale.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Sicurezza Account",
          paragraphs: ["L'utente è responsabile delle proprie credenziali e sessione Google. Segnala accessi non autorizzati a vasil.varshilov13@gmail.com."],
        },
        {
          id: "free-service",
          heading: "5. Servizio Gratuito e Funzionalità Incluse",
          paragraphs: [
            "Budget Force 365 è attualmente fornito gratuitamente.",
            "Tutte le funzionalità sono disponibili senza pagamenti obbligatori, nei limiti tecnici delle risorse: budget, spese, entrate, risparmi, calendario/analisi, sync Supabase, Inventario e IA, Chat IA, import/export, backup Google Drive (`appDataFolder`) e OCR Gemini.",
          ],
          bullets: [
            "Non vi sono pagamenti obbligatori, abbonamenti a pagamento, rinnovi automatici o sblocchi a pagamento.",
            "Eventuali servizi commerciali futuri richiederanno preavviso e nuovi Termini, senza addebiti retroattivi.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Supporto Finanziario Volontario (Revolut)",
          paragraphs: [
            "La finestra opzionale «Supportami!» collega a Revolut (`revolut.me/vasilvarshilov`) per chi desidera contribuire volontariamente allo sviluppo.",
          ],
          bullets: [
            "Il supporto è facoltativo e non richiesto per usare l'app.",
            "Non è ricorrente per impostazione predefinita e non crea abbonamenti o pagamenti automatici.",
            "Non sblocca funzionalità, non aumenta quote OCR/IA e non offre accesso prioritario.",
            "È supporto finanziario volontario, non una donazione benefica fiscalmente deducibile.",
            "Non garantisce funzionalità future né continuità ininterrotta del servizio.",
            "Il link esterno porta su Revolut secondo i termini di Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Limiti Tecnici di Risorse e OCR",
          paragraphs: [
            "La scansione scontrini con Gemini (e le soglie globali giornaliere/mensili) può essere soggetta a limiti tecnici d'uso.",
            "Tali limiti proteggono la disponibilità del servizio ed evitano consumi eccessivi di API; non sono restrizioni commerciali di abbonamento.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Limiti OCR e IA",
          paragraphs: ["Verifica sempre gli importi rilevati prima di salvare."],
        },
        {
          id: "user-data",
          heading: "9. Titolarità dei Dati",
          paragraphs: ["Mantieni la piena proprietà di tutti i dati, ricevute e inventari inseriti."],
        },
        {
          id: "acceptable-use",
          heading: "10. Uso Consentito",
          paragraphs: ["Vietato eludere JWT, duplicare `request_id` o sovraccaricare il Cloudflare Worker."],
        },
        {
          id: "google-drive",
          heading: "11. Backup Google Drive",
          paragraphs: ["I file in `appDataFolder` sono soggetti ai termini e allo spazio del tuo account Google."],
        },
        {
          id: "termination-user",
          heading: "12. Cancellazione dall'Utente",
          paragraphs: ["Eliminazione irreversibile in `Impostazioni → Account ed eliminazione` previa riautenticazione. Lo storico dei consensi resta preservato salvo eliminazione account."],
        },
        {
          id: "termination-operator",
          heading: "13. Sospensione",
          paragraphs: ["Possiamo sospendere account in caso di attacchi o abusi tecnici automatizzati."],
        },
        {
          id: "availability",
          heading: "14. Disponibilità",
          paragraphs: ["Basato su GitHub Pages, Supabase, Cloudflare e Google APIs senza SLA garantito."],
        },
        {
          id: "warranty",
          heading: "15. Esclusione Garanzie",
          paragraphs: ["Fornito \"COSÌ COM'È\" nei limiti di legge."],
        },
        {
          id: "liability",
          heading: "16. Limitazione di Responsabilità",
          paragraphs: ["Nessuna responsabilità dell'operatore individuale per danni indiretti salvo norme inderogabili bulgare ed europee."],
        },
        {
          id: "governing-law",
          heading: "17. Legge Applicabile",
          paragraphs: ["Legge della Repubblica di Bulgaria e dell'UE, salve le tutele inderogabili del consumatore; foro competente: [PLACEHOLDER: Città / Tribunale in Bulgaria]."],
        },
        {
          id: "modifications",
          heading: "18. Modifiche",
          paragraphs: ["Aggiornamenti tramite nuova versione (`2.0-community` o successiva) senza sovrascrivere i consensi precedenti."],
        },
        {
          id: "contact",
          heading: "19. Contatti Legali",
          paragraphs: ["Scrivi a Vasil Varshilov: vasil.varshilov13@gmail.com (Bulgaria, UE; indirizzo postale se applicabile: [PLACEHOLDER: Indirizzo postale])."],
        },
      ],
    },
  },
  pt: {
    privacy: {
      title: "Política de Privacidade",
      subtitle: "Budget Force 365 — Finanças pessoais gratuitas, inventário e sincronização na nuvem",
      effectiveLabel: "Data de revisão / publicação",
      versionLabel: "Versão",
      placeholderBanner:
        "Aviso do Operador: O Budget Force 365 é operado por uma pessoa singular (Vasil Varshilov, Bulgária, UE; não existe empresa registada). Os campos [PLACEHOLDER: ...] indicam detalhes operacionais pendentes (região Supabase, morada postal opcional e prazo exato de logs) a confirmar antes da aprovação formal.",
      sections: [
        {
          id: "controller",
          heading: "1. Responsável pelo Tratamento e Contacto",
          paragraphs: [
            "O Budget Force 365 é operado por Vasil Varshilov enquanto Pessoa Singular / Operador Individual na Bulgária, União Europeia. Não existe atualmente qualquer sociedade comercial nem número de IVA registado.",
            "Contacto de privacidade / RGPD: vasil.varshilov13@gmail.com. Morada postal formal (se aplicável): [PLACEHOLDER: Morada de correspondência, Bulgária, UE]. EPD/DPO: Não aplicável (operador individual; contacto direto em vasil.varshilov13@gmail.com).",
          ],
        },
        {
          id: "scope",
          heading: "2. Âmbito e Arquitetura",
          paragraphs: [
            "Explica o tratamento de dados na aplicação gratuita hospedada no GitHub Pages, autenticação Supabase Auth (email ou Google Login), sincronização Supabase PostgreSQL/Cloud Storage, cópia opcional Google Drive, OCR via Cloudflare Worker (`budgetflows`) e Google Gemini API, e na ligação externa opcional à Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categorias de Dados",
          paragraphs: ["Tratamos apenas os dados necessários às funcionalidades usadas por si:"],
          bullets: [
            "Conta: Email, nome de exibição, método de entrada (palavra-passe ou Google OAuth), função interna e versão/data de aceitação dos Termos.",
            "Finanças: Orçamentos, receitas, despesas, poupanças, recorrências, listas de compras, cálculos de eletricidade e notificações.",
            "Inventário Doméstico: Artigos, divisões, categorias, compras, garantias e fotografias no Supabase Cloud Storage.",
            "Recibos, OCR e IA: Imagens enviadas, itens extraídos, consultas IA e `request_id` para limites técnicos e idempotência.",
            "Armazenamento local e segurança: `localStorage`/`sessionStorage` para cache offline e preferências, contadores de uso e registos transitórios de segurança no Supabase e Cloudflare Worker.",
          ],
        },
        {
          id: "purposes-legal-bases",
          heading: "4. Finalidades e Bases Legais (RGPD)",
          paragraphs: ["Nos termos do art. 6.º(1) do RGPD:"],
          bullets: [
            "Prestação do serviço (art. 6.º(1)(b)): Autenticação, Google Login, sincronização, cálculos, inventário, IA e OCR.",
            "Consentimento (art. 6.º(1)(a)): Ligação opcional ao Google Drive (`appDataFolder`) e aceitação dos Termos.",
            "Interesse legítimo (art. 6.º(1)(f)): Proteção do Worker OCR, limites técnicos, controlo de taxa e registos anónimos de eliminação.",
            "Obrigação legal (art. 6.º(1)(c)): Cumprimento das leis da Bulgária e da União Europeia.",
          ],
        },
        {
          id: "processors",
          heading: "5. Subcontratantes Técnicos e Ligação Externa Revolut",
          paragraphs: ["Não vendemos dados. Fornecedores técnicos utilizados:"],
          bullets: [
            "GitHub Pages: Alojamento estático.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Contas, dados protegidos por RLS, contadores, registos de segurança e anexos.",
            "Cloudflare Worker (`budgetflows`): Valida JWT Supabase, verifica limites técnicos OCR e encaminha recibos para o Google Gemini sem expor chaves no navegador.",
            "Google Gemini API: Extração estruturada de recibos e consultas IA.",
            "Google Drive API (Opcional): Cópias apenas na pasta oculta `appDataFolder` do seu Google Drive.",
            "Revolut (Apoio Voluntário Opcional): O apoio financeiro voluntário via Revolut (`revolut.me/vasilvarshilov`) é opcional. Ao abrir a ligação ou ler o código QR, sai do Budget Force 365 para a Revolut, que trata pagamentos segundo as suas próprias políticas; o Budget Force 365 não recolhe nem guarda dados de cartões ou contas bancárias.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Sem Rastreadores Publicitários",
          paragraphs: [
            "O Budget Force 365 não inclui Google Analytics, Meta Pixel, Mixpanel nem SDKs de publicidade.",
            "`localStorage` e `sessionStorage` destinam-se apenas a cache offline, preferências e sessão.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Transferências Internacionais",
          paragraphs: [
            "Processamento na região Supabase [PLACEHOLDER: Região da base de dados], rede Cloudflare e Google APIs ao abrigo de Cláusulas Contratuais-Tipo (SCC) ou decisões de adequação.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservação e Eliminação",
          paragraphs: [
            "Os dados ativos permanecem até à eliminação manual ou da conta em `Definições → Conta e eliminação`.",
            "Ao eliminar a conta, perfil, dados financeiros, inventário, fotos e contadores são apagados do Supabase; mantêm-se apenas registos anonimizados e um hash SHA-256 irreversível sem dados pessoais.",
            "Registos técnicos transitórios seguem as políticas operacionais da infraestrutura ([PLACEHOLDER: Prazo exato de retenção de logs se definido]).",
            "As cópias no seu Google Drive (`appDataFolder`) permanecem sob o seu controlo exclusivo.",
          ],
        },
        {
          id: "rights",
          heading: "9. Os Seus Direitos",
          paragraphs: [
            "Acesso, retificação, portabilidade (JSON/CSV), limitação, oposição e eliminação definitiva em `Definições → Conta e eliminação` ou via vasil.varshilov13@gmail.com.",
            "Autoridade de controlo: Comissão de Proteção de Dados Pessoais da Bulgária (CPDP) ou autoridade local ([PLACEHOLDER: Ligação da autoridade de controlo]).",
          ],
        },
        {
          id: "children",
          heading: "10. Menores",
          paragraphs: ["Destinado a maiores de 18 anos (mínimo 16 anos ao abrigo do RGPD)."],
        },
        {
          id: "security",
          heading: "11. Segurança",
          paragraphs: [
            "Encriptação HTTPS, políticas RLS PostgreSQL, validação JWT em cada OCR, limites técnicos e reautenticação obrigatória antes de apagar a conta.",
          ],
        },
        {
          id: "changes",
          heading: "12. Alterações",
          paragraphs: ["As atualizações refletem-se na versão e data apresentadas na aplicação ([PLACEHOLDER: Data oficial de aprovação se republicada])."],
        },
      ],
    },
    terms: {
      title: "Termos de Serviço",
      subtitle: "Budget Force 365 — Edição Comunitária Gratuita e Apoio Voluntário",
      effectiveLabel: "Data de revisão / publicação",
      versionLabel: "Versão",
      placeholderBanner:
        "Aviso do operador: O Budget Force 365 é disponibilizado gratuitamente por Vasil Varshilov (pessoa singular, Bulgária, UE). Os campos [PLACEHOLDER: ...] assinalam detalhes formais pendentes (morada postal opcional e cidade do tribunal competente na Bulgária).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Aceitação",
          paragraphs: [
            "Ao registar-se, assinalar a caixa de consentimento ou continuar a utilizar o Budget Force 365, aceita estes Termos (Versão 2.0-community) e a Política de Privacidade.",
            "Operador: Vasil Varshilov (Pessoa Singular), Bulgária, União Europeia. Contacto: vasil.varshilov13@gmail.com. Não existe empresa registada. Morada postal (se aplicável): [PLACEHOLDER: Morada de correspondência, Bulgária, UE].",
          ],
        },
        {
          id: "eligibility",
          heading: "2. Elegibilidade",
          paragraphs: ["Deve ter pelo menos 18 anos ou maioridade legal."],
        },
        {
          id: "no-advice",
          heading: "3. Sem Aconselhamento Financeiro, Fiscal ou Jurídico",
          paragraphs: [
            "O Budget Force 365 é uma ferramenta organizacional. Cálculos, OCR e IA não constituem aconselhamento financeiro, fiscal ou jurídico.",
          ],
        },
        {
          id: "accounts",
          heading: "4. Segurança da Conta",
          paragraphs: ["É responsável pela proteção das suas credenciais e sessão Google. Comunique acessos indevidos para vasil.varshilov13@gmail.com."],
        },
        {
          id: "free-service",
          heading: "5. Serviço Gratuito e Funcionalidades Incluídas",
          paragraphs: [
            "O Budget Force 365 é atualmente fornecido gratuitamente.",
            "Todas as funcionalidades estão disponíveis sem pagamento obrigatório, sujeitas a limites técnicos razoáveis de recursos: orçamentos, despesas, receitas, poupanças, calendário/análises, sincronização Supabase, Inventário e IA, Chat IA, importação/exportação, cópia Google Drive (`appDataFolder`) e OCR Gemini.",
          ],
          bullets: [
            "Não existem pagamentos obrigatórios, subscrições pagas, renovações automáticas nem desbloqueios pagos.",
            "Quaisquer serviços comerciais futuros exigiriam aviso prévio e novos Termos, sem cobranças retroativas.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Apoio Financeiro Voluntário (Revolut)",
          paragraphs: [
            "A janela opcional «Apoie o projeto!» liga à Revolut (`revolut.me/vasilvarshilov`) para quem desejar contribuir voluntariamente.",
          ],
          bullets: [
            "O apoio é facultativo e não é necessário para utilizar a aplicação.",
            "Não é recorrente por omissão e não cria subscrições nem cobranças automáticas.",
            "Não desbloqueia funcionalidades, não aumenta quotas OCR/IA nem concede acesso prioritário.",
            "É apoio financeiro voluntário e não um donativo de caridade fiscalmente dedutível.",
            "Não garante funcionalidades futuras nem disponibilidade ininterrupta.",
            "A ligação externa encaminha para a Revolut ao abrigo dos termos da Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Limites Técnicos de Recursos e OCR",
          paragraphs: [
            "A leitura de recibos com Gemini (e os limites globais diários/mensais) pode estar sujeita a limites técnicos de utilização.",
            "Estes limites protegem a disponibilidade do serviço e previnem consumo excessivo de API; não são restrições comerciais de subscrição.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Limitações de OCR e IA",
          paragraphs: ["Confirme sempre os valores extraídos antes de guardar."],
        },
        {
          id: "user-data",
          heading: "9. Propriedade dos Dados",
          paragraphs: ["Mantém total propriedade sobre os seus dados financeiros, recibos e inventário."],
        },
        {
          id: "acceptable-use",
          heading: "10. Utilização Aceitável",
          paragraphs: ["É proibido contornar JWT, repetir `request_id` ou sobrecarregar o Worker Cloudflare."],
        },
        {
          id: "google-drive",
          heading: "11. Cópia no Google Drive",
          paragraphs: ["Os ficheiros em `appDataFolder` regem-se pelos termos e espaço da sua conta Google."],
        },
        {
          id: "termination-user",
          heading: "12. Eliminação pelo Utilizador",
          paragraphs: ["Eliminação irreversível em `Definições → Conta e eliminação` após reautenticação. O histórico anterior de consentimento é preservado salvo eliminação da conta."],
        },
        {
          id: "termination-operator",
          heading: "13. Suspensão",
          paragraphs: ["Podemos suspender contas em caso de ataques ou abuso técnico automatizado."],
        },
        {
          id: "availability",
          heading: "14. Disponibilidade",
          paragraphs: ["Dependente de GitHub Pages, Supabase, Cloudflare e Google APIs sem garantia SLA."],
        },
        {
          id: "warranty",
          heading: "15. Exclusão de Garantias",
          paragraphs: ["Fornecido \"TAL COMO ESTÁ\" na máxima extensão legal."],
        },
        {
          id: "liability",
          heading: "16. Limitação de Responsabilidade",
          paragraphs: ["Sem responsabilidade do operador individual por perdas indiretas, sujeito às leis imperativas da Bulgária e da UE."],
        },
        {
          id: "governing-law",
          heading: "17. Lei Aplicável",
          paragraphs: ["Leis da República da Bulgária e da União Europeia, sem prejuízo de direitos imperativos do consumidor; foro: [PLACEHOLDER: Cidade / Tribunal na Bulgária]."],
        },
        {
          id: "modifications",
          heading: "18. Alterações",
          paragraphs: ["Atualizações refletidas por nova versão (`2.0-community` ou posterior) sem sobrescrever consentimentos anteriores."],
        },
        {
          id: "contact",
          heading: "19. Contacto Legal",
          paragraphs: ["Contacte Vasil Varshilov em vasil.varshilov13@gmail.com (Bulgária, UE; morada postal se aplicável: [PLACEHOLDER: Morada postal])."],
        },
      ],
    },
  },
};
