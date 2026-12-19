import type { LocaleLegalBundle } from "./legalTypes";

export const LEGAL_BUNDLES_ROMANCE: Record<"es" | "fr" | "it" | "pt", LocaleLegalBundle> = {
  es: {
    privacy: {
      title: "Política de Privacidad",
      subtitle: "Budget Force 365 — Finanzas personales gratuitas, inventario del hogar y sincronización",
      effectiveLabel: "Última actualización",
      versionLabel: "Versión",
      placeholderBanner:
        "Aviso del operador y del servicio: Budget Force 365 es desarrollado y operado por una persona física (Vasil Varshilov, Plovdiv, Bulgaria, Unión Europea; no existe empresa registrada). Todas las funciones actuales son gratuitas, sujetas a límites técnicos de recursos. Contacto: vasil.varshilov@yahoo.com (actualizado el 18 de diciembre de 2026).",
      sections: [
        {
          id: "controller",
          heading: "1. Responsable del Tratamiento y Contacto",
          paragraphs: [
            "Budget Force 365 es desarrollado y operado por Vasil Varshilov como Persona Física / Operador Individual establecido en Plovdiv, Bulgaria, Unión Europea. No existe sociedad mercantil, número de registro empresarial ni número de IVA.",
            "Contacto de correspondencia y privacidad: Vasil Varshilov, Plovdiv, Bulgaria — Correo: vasil.varshilov@yahoo.com. Al tratarse de una persona física, no se publica una dirección residencial privada en el sitio web. Este correo atiende consultas de privacidad, derechos RGPD, eliminación de cuentas, soporte, sugerencias y avisos legales. DPD: No aplicable.",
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
            "Datos de cuenta: Correo electrónico, nombre visible, proveedor de acceso (contraseña o Google OAuth), rol interno y versión/fecha de aceptación e historial de Términos.",
            "Datos financieros: Presupuestos, ingresos, gastos, ahorros, reglas recurrentes, listas de compra, cálculos eléctricos y notificaciones.",
            "Inventario del Hogar: Artículos, estancias, categorías, compras, garantías y fotos en Supabase Cloud Storage.",
            "Recibos, OCR e IA: Imágenes subidas, texto/artículos extraídos, consultas IA e identificadores (`request_id`) para límites técnicos e idempotencia.",
            "Almacenamiento local y seguridad: `localStorage` y `sessionStorage` para caché sin conexión y preferencias, junto con registros técnicos de uso, tasa, seguridad y auditoría en Supabase y Cloudflare Worker.",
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
            "GitHub Pages y GitHub Actions: Alojamiento estático y flujos manuales de copia cifrada almacenados temporalmente como artefactos cifrados en GitHub Actions.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Cuentas, datos protegidos por RLS, registros técnicos de uso OCR/IA, auditoría administrativa y archivos.",
            "Cloudflare Worker (`budgetflows`): Valida JWT de Supabase, verifica créditos técnicos OCR y límites globales, aplica control de tasa en memoria y envía recibos a Google Gemini sin exponer claves en el navegador.",
            "Google Gemini API: Procesa imágenes de recibos y consultas IA enviadas por usted para devolver resultados estructurados.",
            "Google Drive API (Opcional): Guarda copias de seguridad exclusivamente en la carpeta oculta `appDataFolder` de su Google Drive.",
            "Revolut (Apoyo Voluntario Opcional): El apoyo financiero voluntario mediante Revolut (`revolut.me/vasilvarshilov`) es opcional e independiente del acceso. Al abrir el enlace o escanear el código QR sale de Budget Force 365 hacia Revolut, que trata los datos de pago según sus propias políticas; Budget Force 365 no recopila ni almacena tarjetas ni credenciales bancarias ni afirma qué información muestra Revolut al destinatario.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Sin Rastreadores Publicitarios",
          paragraphs: [
            "Budget Force 365 no incluye Google Analytics, Meta Pixel, Mixpanel ni SDKs publicitarios o cookies de seguimiento entre sitios.",
            "`localStorage` y `sessionStorage` se usan solo localmente para caché sin conexión, preferencias y continuidad de sesión hasta su borrado manual o al cerrar sesión/eliminar la cuenta.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Región de la Base de Datos y Transferencias Internacionales",
          paragraphs: [
            "La base de datos principal de Budget Force 365 está alojada a través de Supabase en la región West EU (Irlanda), Unión Europea (AWS `eu-west-1`).",
            "Esta ubicación verificada en la UE se aplica únicamente a la base de datos principal de Supabase. Otros componentes de infraestructura — como la red global de Cloudflare (`budgetflows` Worker), Google APIs (Gemini API, Google OAuth, Google Drive opcional), GitHub (Pages y copias cifradas en GitHub Actions) y Revolut (si accede voluntariamente) — operan globalmente o pueden tratar datos fuera de Bulgaria y del EEE.",
            "Cuando se traten datos fuera del EEE por estos proveedores externos, dichas transferencias quedan sujetas a los mecanismos de salvaguardia, decisiones de adecuación y condiciones contractuales de cada proveedor.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservación, Registros Técnicos, Copias y Eliminación",
          paragraphs: [
            "Budget Force 365 utiliza registros técnicos y de diagnóstico para garantizar la seguridad, detectar errores y mantener el funcionamiento normal de la aplicación. Los plazos de conservación dependen del tipo de información, el proveedor utilizado y la configuración aplicable. Los datos se conservan solo mientras sean necesarios para su finalidad o para cumplir obligaciones legales.",
            "Sus registros activos permanecen en Supabase hasta que los elimine o borre su cuenta en `Ajustes → Cuenta y eliminación`.",
          ],
          bullets: [
            "Registros de plataforma Supabase (Auth, PostgreSQL, API y Edge Functions): Gestionados según la configuración operativa de Supabase; al borrar la cuenta se elimina su usuario Auth y datos de la app, mientras los registros de plataforma siguen la retención del proveedor.",
            "Cloudflare Worker (`budgetflows`): Diagnósticos según retención operativa de Cloudflare; controles en memoria caducan automáticamente tras 60 segundos (límites por IP/usuario) y 5 minutos (bloqueo por fallos de autenticación e idempotencia `request_id`).",
            "Registros de uso OCR e IA: Las filas por usuario (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) aplican créditos diarios UTC acumulables y topes mensuales (sin traslado al mes siguiente) y se eliminan por completo al borrar la cuenta; los contadores globales agregados sin datos personales (`ocr_global_usage_counters`) se mantienen para proteger los límites del servicio.",
            "Auditoría administrativa y eliminación: `admin_audit_logs` no tiene caducidad automática, pero anonimiza los datos personales al borrar la cuenta. El estado transitorio `account_deletion_requests` (incluido su bloqueo de 15 minutos) se elimina al finalizar, y `account_deletion_logs` conserva un hash HMAC-SHA256 irreversible sin datos personales para integridad de seguridad.",
            "Copias cifradas en GitHub Actions y copias descargadas: Los artefactos cifrados AES-256-GCM en GitHub Actions (`budget-force-365-supabase-backup`) tienen retención automática configurada de 7 días (`retention-days: 7`). Las copias existentes no se borran inmediatamente al eliminar una cuenta; los artefactos caducan a los 7 días y las copias descargadas localmente o guardadas en Google Drive (`appDataFolder`) permanecen bajo su control hasta su eliminación manual.",
          ],
        },
        {
          id: "rights",
          heading: "9. Sus Derechos y Autoridad de Control",
          paragraphs: [
            "Puede acceder, rectificar, exportar (JSON/CSV), limitar, oponerse, retirar consentimientos y eliminar su cuenta en `Ajustes → Cuenta y eliminación` escribiendo también a Vasil Varshilov a vasil.varshilov@yahoo.com.",
            "También puede reclamar ante su autoridad local de la UE/EEE o ante la autoridad de control búlgara: Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), web: https://cpdp.bg/, correo: kzld@cpdp.bg, dirección: 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofía, Bulgaria. Nota: Esta es la dirección de la autoridad supervisora búlgara, no la dirección del desarrollador.",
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
            "Aplicamos HTTPS, Row-Level Security (RLS) en PostgreSQL, validación JWT en cada solicitud OCR, límites técnicos, cifrado AES-256-GCM en artefactos de respaldo y reautenticación obligatoria antes de eliminar la cuenta.",
          ],
        },
        {
          id: "changes",
          heading: "12. Cambios en la Política",
          paragraphs: [
            "Esta revisión aprobada tiene fecha del 18 de diciembre de 2026 (`2026-12-18`). Cualquier actualización futura actualizará la versión y la fecha mostradas en la aplicación.",
          ],
        },
      ],
    },
    terms: {
      title: "Términos de Servicio",
      subtitle: "Budget Force 365 — Servicio Gratuito y Apoyo Voluntario",
      effectiveLabel: "Última actualización",
      versionLabel: "Versión",
      placeholderBanner:
        "Aviso del operador y del servicio: Budget Force 365 se ofrece actualmente de forma gratuita por Vasil Varshilov (persona física, Plovdiv, Bulgaria, Unión Europea; sin empresa registrada). Contacto: vasil.varshilov@yahoo.com (actualizado el 18 de diciembre de 2026).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Aceptación y Datos del Operador",
          paragraphs: [
            "Al crear una cuenta, marcar la casilla de aceptación o continuar usando Budget Force 365, acepta estos Términos (Versión 2.0-community) y reconoce la Política de Privacidad.",
            "Operador: Vasil Varshilov (Persona Física / Individual), con sede en Plovdiv, Bulgaria, Unión Europea. Correo: vasil.varshilov@yahoo.com. No existe empresa registrada ni número de IVA. Al operar como persona física, no se publica una dirección residencial privada en el sitio web.",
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
          paragraphs: ["Usted es responsable de sus credenciales y sesión de Google. Notifique accesos no autorizados a vasil.varshilov@yahoo.com."],
        },
        {
          id: "free-service",
          heading: "5. Servicio Gratuito y Funciones Incluidas",
          paragraphs: [
            "Budget Force 365 se ofrece de forma gratuita.",
            "Todas las funciones actuales están disponibles sin pago obligatorio, sujetas a límites técnicos razonables de recursos: presupuestos, gastos, ingresos, ahorros, calendario y análisis, sincronización Supabase, Inventario del Hogar e IA, Chat IA, importación/exportación de archivos, copia en Google Drive (`appDataFolder`) y escaneo OCR de recibos con Gemini.",
          ],
          bullets: [
            "No existen pagos obligatorios, suscripciones de pago, renovaciones automáticas ni desbloqueos de pago.",
            "Cualquier servicio comercial futuro requeriría aviso previo y nuevos Términos, sin cobros retroactivos.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Apoyo Financiero Voluntario (Revolut)",
          paragraphs: [
            "El modal opcional «¡Apóyame!» enlaza con Revolut (`https://revolut.me/vasilvarshilov`, `@vasilvarshilov`) para quienes deseen contribuir voluntariamente al desarrollo y mantenimiento.",
          ],
          bullets: [
            "El apoyo es opcional, independiente del acceso y no es necesario para usar ninguna función.",
            "No es recurrente por defecto ni crea suscripciones u obligaciones de pago automático.",
            "No compra funciones adicionales, no aumenta cuotas OCR o de IA ni otorga prioridad.",
            "Es un apoyo financiero voluntario, no una donación benéfica deducible de impuestos.",
            "No garantiza funciones futuras ni disponibilidad ininterrumpida.",
            "Abrir Revolut le lleva a una plataforma externa sujeta a las condiciones de Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Límites Técnicos de Recursos y OCR",
          paragraphs: [
            "El escaneo de recibos con Gemini (incluidos los créditos diarios UTC acumulables con tope mensual y las salvaguardas globales) está sujeto a límites técnicos de uso.",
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
          paragraphs: ["Puede eliminar su cuenta irreversiblemente en `Ajustes → Cuenta y eliminación` tras reautenticarse. Se borran su perfil, datos financieros, inventario, archivos y registros de uso en Supabase; las copias externas en Google Drive o locales quedan bajo su control y los artefactos cifrados en GitHub Actions caducan a los 7 días."],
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
          paragraphs: [
            "Estos Términos de Servicio se rigen por las leyes de la República de Bulgaria.",
            "El operador de Budget Force 365 está establecido en Plovdiv, Bulgaria.",
            "Cualquier controversia será resuelta por los tribunales competentes de conformidad con la legislación aplicable, sin limitar ningún derecho imperativo del consumidor.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Modificaciones",
          paragraphs: ["Las actualizaciones usan una nueva versión (`2.0-community` o posterior) sin sobrescribir consentimientos anteriores. Revisión vigente desde el 18 de diciembre de 2026 (`2026-12-18`)."],
        },
        {
          id: "contact",
          heading: "19. Contacto Legal",
          paragraphs: ["Para avisos legales, soporte y consultas: Vasil Varshilov, Plovdiv, Bulgaria, correo: vasil.varshilov@yahoo.com."],
        },
      ],
    },
  },
  fr: {
    privacy: {
      title: "Politique de Confidentialité",
      subtitle: "Budget Force 365 — Finances personnelles gratuites, inventaire et synchro cloud",
      effectiveLabel: "Dernière mise à jour",
      versionLabel: "Version",
      placeholderBanner:
        "Mention Opérateur et Service : Budget Force 365 est développé et exploité par une personne physique (Vasil Varshilov, Plovdiv, Bulgarie, Union européenne ; aucune société enregistrée). Toutes les fonctionnalités actuelles sont gratuites dans le respect de limites techniques. Contact : vasil.varshilov@yahoo.com (mis à jour le 18 décembre 2026).",
      sections: [
        {
          id: "controller",
          heading: "1. Responsable de Traitement et Contact",
          paragraphs: [
            "Budget Force 365 est développé et exploité par Vasil Varshilov, Personne Physique / Opérateur Individuel établi à Plovdiv, Bulgarie, Union européenne. Aucune société commerciale ni numéro de TVA n'existe.",
            "Contact confidentialité et correspondance : Vasil Varshilov, Plovdiv, Bulgarie — E-mail : vasil.varshilov@yahoo.com. L'opérateur étant une personne physique, aucune adresse résidentielle privée n'est publiée sur le site. Cette adresse reçoit les demandes RGPD, demandes de suppression de compte, retours et notifications légales. DPO : Non applicable.",
          ],
        },
        {
          id: "scope",
          heading: "2. Périmètre et Architecture",
          paragraphs: [
            "Cette politique décrit le traitement de vos données sur l'application gratuite hébergée sur GitHub Pages, l'authentification Supabase Auth (e-mail ou Google Login), Supabase PostgreSQL et Cloud Storage, la sauvegarde Google Drive optionnelle, l'OCR via Cloudflare Worker (`budgetflows`) et Google Gemini API, ainsi que le lien externe optionnel Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Données Traitées",
          paragraphs: ["Nous traitons uniquement les données nécessaires aux fonctionnalités activées :"],
          bullets: [
            "Compte : E-mail, nom affiché, méthode de connexion (mot de passe ou Google OAuth), rôle interne et version/horodatage et historique d'acceptation des Conditions.",
            "Finances : Budgets, revenus, dépenses, épargne, récurrences, listes de courses, estimations électriques et notifications.",
            "Inventaire Domestique : Articles, pièces, catégories, achats, garanties et photos dans Supabase Cloud Storage.",
            "Reçus, OCR & IA : Photos envoyées, articles extraits, requêtes IA et identifiants `request_id` pour les limites techniques et l'idempotence.",
            "Stockage local & sécurité : `localStorage`/`sessionStorage` pour le cache hors ligne et préférences, ainsi que les journaux techniques d'usage, de débit, de sécurité et d'audit dans Supabase et Cloudflare Worker.",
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
            "GitHub Pages & GitHub Actions : Hébergement statique et sauvegardes chiffrées manuelles conservées temporairement comme artefacts chiffrés GitHub Actions.",
            "Supabase (Auth, PostgreSQL, Cloud Storage) : Comptes, données RLS, journaux techniques OCR/IA, audit administratif et pièces jointes.",
            "Cloudflare Worker (`budgetflows`) : Vérifie les JWT Supabase, contrôle les crédits OCR techniques et plafonds globaux, applique une limitation en mémoire et transmet les reçus à Google Gemini sans exposer de clé API dans le navigateur.",
            "Google Gemini API : Extraction structurée de reçus et requêtes IA.",
            "Google Drive API (Optionnel) : Sauvegarde exclusivement dans le dossier caché `appDataFolder` de votre Google Drive.",
            "Revolut (Soutien Volontaire Optionnel) : Le soutien financier via Revolut (`revolut.me/vasilvarshilov`) est facultatif et indépendant de l'accès. En ouvrant le lien ou le QR code, vous quittez Budget Force 365 vers Revolut ; Budget Force 365 ne collecte ni ne stocke aucune donnée bancaire ou de carte.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Aucun Traceur Publicitaire",
          paragraphs: [
            "Budget Force 365 n'inclut aucun Google Analytics, Meta Pixel, Mixpanel ni SDK publicitaire.",
            "`localStorage` et `sessionStorage` servent uniquement localement au cache hors ligne, aux préférences et à la continuité de session jusqu'à leur suppression par l'utilisateur ou lors de la déconnexion/suppression.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Région de la Base de Données & Transferts Internationaux",
          paragraphs: [
            "La base de données principale de Budget Force 365 est hébergée via Supabase dans la région West EU (Irlande), Union européenne (AWS `eu-west-1`).",
            "Cette localisation UE vérifiée concerne uniquement la base de données principale Supabase. Les autres services utilisés — le réseau mondial Cloudflare (`budgetflows` Worker), Google APIs (Gemini, Google OAuth, Google Drive optionnel), GitHub (Pages et artefacts chiffrés GitHub Actions) et Revolut (en cas d'ouverture volontaire) — opèrent à l'échelle mondiale ou peuvent impliquer un traitement hors de Bulgarie et de l'EEE.",
            "Tout transfert hors EEE par ces prestataires reste régi par les garanties, décisions d'adéquation et conditions contractuelles propres à chaque fournisseur.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservation, Journaux Techniques, Sauvegardes et Suppression",
          paragraphs: [
            "Budget Force 365 utilise des journaux techniques et de diagnostic pour assurer la sécurité, détecter les erreurs et maintenir le bon fonctionnement de l'application. Les durées de conservation dépendent de la nature des données, du prestataire et des réglages applicables, et ne dépassent pas la durée nécessaire à la finalité ou à une obligation légale.",
            "Les données actives restent conservées dans Supabase jusqu'à leur suppression ou la suppression du compte dans `Paramètres → Compte et suppression`.",
          ],
          bullets: [
            "Journaux plateforme Supabase (Auth, PostgreSQL, API et Edge Functions) : Gérés selon les durées opérationnelles de Supabase ; la suppression du compte efface l'utilisateur Auth et les données applicatives, tandis que les journaux plateforme suivent la rétention du fournisseur.",
            "Cloudflare Worker (`budgetflows`) : Diagnostics soumis aux règles Cloudflare ; fenêtres de sécurité en mémoire expirant automatiquement après 60 secondes (limites IP/utilisateur) et 5 minutes (protection anti-échecs auth et cache `request_id`).",
            "Registres OCR & IA : Les lignes par utilisateur (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) appliquent les crédits quotidiens UTC cumulables et plafonds mensuels (sans report au mois suivant) et sont effacées lors de la suppression du compte ; les compteurs globaux agrégés non personnels (`ocr_global_usage_counters`) demeurent pour les seuils de service.",
            "Audit administratif et suppression : `admin_audit_logs` n'expire pas automatiquement mais anonymise les données personnelles lors de la suppression du compte. `account_deletion_requests` (dont le verrouillage de 15 minutes) est effacé à l'issue de la suppression, et `account_deletion_logs` conserve un hachage HMAC-SHA256 non personnel pour l'intégrité.",
            "Sauvegardes chiffrées GitHub Actions & exports : Les artefacts chiffrés AES-256-GCM dans GitHub Actions (`budget-force-365-supabase-backup`) expirent automatiquement après 7 jours (`retention-days: 7`). Les copies existantes ne sont pas effacées immédiatement lors de la suppression d'un compte ; vos sauvegardes téléchargées ou Google Drive (`appDataFolder`) restent sous votre contrôle.",
          ],
        },
        {
          id: "rights",
          heading: "9. Vos Droits et Autorité de Contrôle",
          paragraphs: [
            "Droits d'accès, rectification, export (JSON/CSV), limitation, opposition et suppression définitive via `Paramètres → Compte et suppression` ou auprès de Vasil Varshilov à vasil.varshilov@yahoo.com.",
            "Autorité de contrôle compétente : votre autorité locale de l'UE/EEE ou l'autorité bulgare : Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), site web : https://cpdp.bg/, e-mail : kzld@cpdp.bg, adresse : 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgarie. Remarque : il s'agit de l'adresse de l'autorité de contrôle bulgare et non de celle du développeur.",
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
            "Chiffrement HTTPS, politiques RLS PostgreSQL, vérification JWT OCR, limites techniques, chiffrement AES-256-GCM des sauvegardes et ré-authentification obligatoire avant suppression.",
          ],
        },
        {
          id: "changes",
          heading: "12. Modifications",
          paragraphs: ["Cette révision approuvée est datée du 18 décembre 2026 (`2026-12-18`). Toute révision future met à jour la version et la date affichées dans l'application."],
        },
      ],
    },
    terms: {
      title: "Conditions d'Utilisation",
      subtitle: "Budget Force 365 — Service Gratuit et Soutien Volontaire",
      effectiveLabel: "Dernière mise à jour",
      versionLabel: "Version",
      placeholderBanner:
        "Avis opérateur et service : Budget Force 365 est fourni gratuitement par Vasil Varshilov (personne physique, Plovdiv, Bulgarie, Union européenne ; aucune société enregistrée). Contact : vasil.varshilov@yahoo.com (mis à jour le 18 décembre 2026).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Acceptation et Informations Opérateur",
          paragraphs: [
            "En créant un compte, en cochant la case d'acceptation ou en utilisant Budget Force 365, vous acceptez ces Conditions (Version 2.0-community) et la Politique de Confidentialité.",
            "Opérateur : Vasil Varshilov (Personne Physique), établi à Plovdiv, Bulgarie, Union européenne. Contact : vasil.varshilov@yahoo.com. Aucune société enregistrée ni numéro de TVA. Aucune adresse résidentielle privée n'est publiée sur ce site.",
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
          paragraphs: ["Vous êtes responsable de vos identifiants et session Google. Signalez tout accès non autorisé à vasil.varshilov@yahoo.com."],
        },
        {
          id: "free-service",
          heading: "5. Service Gratuit et Fonctionnalités Accessibles",
          paragraphs: [
            "Budget Force 365 est fourni gratuitement.",
            "Toutes les fonctionnalités actuelles sont accessibles sans paiement obligatoire, sous réserve de limites techniques raisonnables : budgets, dépenses, revenus, épargne, calendrier et analyses, synchro Supabase, Inventaire et IA, Chat IA, import/export, sauvegarde Google Drive (`appDataFolder`) et OCR Gemini.",
          ],
          bullets: [
            "Aucun paiement obligatoire, abonnement payant, renouvellement automatique ou déblocage payant n'est actif.",
            "Toute future offre payante nécessiterait un préavis clair et de nouvelles Conditions sans facturation rétroactive.",
          ],
        },
        {
          id: "voluntary-support",
          heading: "6. Soutien Financier Volontaire (Revolut)",
          paragraphs: [
            "La fenêtre optionnelle « Me soutenir ! » renvoie vers Revolut (`https://revolut.me/vasilvarshilov`, `@vasilvarshilov`) pour soutenir volontairement le projet.",
          ],
          bullets: [
            "Le soutien est facultatif, indépendant de l'accès et non requis pour utiliser l'application.",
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
            "Le scan de reçus via Gemini (crédits quotidiens UTC cumulables avec plafond mensuel et seuils globaux) est soumis à des limites techniques d'utilisation.",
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
          paragraphs: ["Suppression définitive possible dans `Paramètres → Compte et suppression` après ré-authentification. Profil, données financières, inventaire, fichiers et journaux d'usage Supabase sont effacés ; les copies Google Drive ou locales restent sous votre contrôle et les artefacts GitHub Actions expirent après 7 jours."],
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
          heading: "17. Droit Applicable et Juridiction",
          paragraphs: [
            "Les présentes Conditions d'Utilisation sont régies par le droit de la République de Bulgarie.",
            "L'opérateur de Budget Force 365 est établi à Plovdiv, Bulgarie.",
            "Tout litige sera tranché par les juridictions compétentes conformément au droit applicable, sans limiter les droits impératifs des consommateurs.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Révisions",
          paragraphs: ["Toute révision met à jour la version (`2.0-community` ou ultérieure) sans écraser l'historique existant. Révision datée du 18 décembre 2026 (`2026-12-18`)."],
        },
        {
          id: "contact",
          heading: "19. Contact Légal",
          paragraphs: ["Pour toute notification légale ou question : Vasil Varshilov, Plovdiv, Bulgarie, e-mail : vasil.varshilov@yahoo.com."],
        },
      ],
    },
  },
  it: {
    privacy: {
      title: "Informativa sulla Privacy",
      subtitle: "Budget Force 365 — Finanze personali gratuite, inventario e sincronizzazione cloud",
      effectiveLabel: "Ultimo aggiornamento",
      versionLabel: "Versione",
      placeholderBanner:
        "Avviso Operatore e Servizio: Budget Force 365 è sviluppato e gestito da una persona fisica (Vasil Varshilov, Plovdiv, Bulgaria, Unione Europea; nessuna società registrata). Tutte le funzionalità attuali sono gratuite nei limiti tecnici delle risorse. Contatto: vasil.varshilov@yahoo.com (aggiornato il 18 dicembre 2026).",
      sections: [
        {
          id: "controller",
          heading: "1. Titolare del Trattamento e Contatti",
          paragraphs: [
            "Budget Force 365 è sviluppato e gestito da Vasil Varshilov come Persona Fisica / Operatore Individuale stabilito a Plovdiv, Bulgaria, Unione Europea. Non esiste alcuna società registrata né partita IVA.",
            "Contatto per corrispondenza e privacy: Vasil Varshilov, Plovdiv, Bulgaria — Email: vasil.varshilov@yahoo.com. Poiché l'operatore è una persona fisica, nessun indirizzo di residenza privato è pubblicato sul sito web. Questa email gestisce richieste privacy, diritti GDPR, supporto per eliminazione account, feedback e comunicazioni legali. DPO: Non applicabile.",
          ],
        },
        {
          id: "scope",
          heading: "2. Ambito e Architettura",
          paragraphs: [
            "Descrive il trattamento dei dati nell'app gratuita su GitHub Pages, autenticazione Supabase Auth (email o Google Login), sincronizzazione Supabase PostgreSQL e Cloud Storage, backup opzionale Google Drive, OCR via Cloudflare Worker (`budgetflows`) e Google Gemini API, nonché il link esterno opzionale a Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categorie di Dati",
          paragraphs: ["Trattiamo solo i dati necessari alle funzionalità utilizzate:"],
          bullets: [
            "Account: Email, nome visualizzato, metodo di accesso (password o Google OAuth), ruolo interno e data/versione e storico di accettazione dei Termini.",
            "Dati Finanziari: Budget, entrate, spese, risparmi, ricorrenze, liste della spesa, calcoli elettricità e notifiche.",
            "Inventario Domestico: Articoli, stanze, categorie, acquisti, garanzie e foto su Supabase Cloud Storage.",
            "Scontrini, OCR e IA: Immagini caricate, voci estratte, richieste IA e `request_id` per limiti tecnici e idempotenza.",
            "Memoria locale e sicurezza: `localStorage`/`sessionStorage` per cache offline e preferenze, oltre a registri tecnici di utilizzo, rate-limit, sicurezza e audit su Supabase e Cloudflare Worker.",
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
            "GitHub Pages e GitHub Actions: Hosting statico e flussi manuali di backup cifrati archiviati temporaneamente come artefatti cifrati.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Account, dati RLS, registri tecnici OCR/IA, audit amministrativo e file.",
            "Cloudflare Worker (`budgetflows`): Verifica JWT Supabase, crediti OCR tecnici e limiti globali, applica limiti temporanei in memoria e inoltra a Google Gemini senza esporre chiavi nel browser.",
            "Google Gemini API: Estrazione dati da scontrini e richieste IA.",
            "Google Drive API (Opzionale): Backup solo nella cartella nascosta `appDataFolder` del tuo Drive.",
            "Revolut (Supporto Volontario Opzionale): Il supporto tramite Revolut (`revolut.me/vasilvarshilov`) è facoltativo e indipendente dall'accesso. Aprendo il link o il QR code esci da Budget Force 365 verso Revolut; Budget Force 365 non raccoglie né memorizza dati di carte o conti bancari.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Nessun Tracker Pubblicitario",
          paragraphs: [
            "Budget Force 365 non utilizza Google Analytics, Meta Pixel, Mixpanel né SDK pubblicitari.",
            "`localStorage` e `sessionStorage` servono solo localmente per cache offline, preferenze e sessione fino a rimozione manuale o disconnessione/eliminazione.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Regione del Database e Trasferimenti Internazionali",
          paragraphs: [
            "Il database principale di Budget Force 365 è ospitato tramite Supabase nella regione West EU (Irlanda), Unione Europea (AWS `eu-west-1`).",
            "Questa collocazione UE verificata riguarda esclusivamente il database principale Supabase. Altri componenti — tra cui la rete globale Cloudflare (`budgetflows` Worker), Google APIs (Gemini, Google OAuth, Google Drive opzionale), GitHub (Pages e artefatti cifrati GitHub Actions) e Revolut (in caso di accesso volontario) — operano a livello globale o possono trattare dati al di fuori della Bulgaria e dello SEE.",
            "Eventuali trasferimenti al di fuori dello SEE da parte di tali fornitori restano disciplinati dalle garanzie, decisioni di adeguatezza e condizioni contrattuali di ciascun fornitore.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservazione, Log Tecnici, Backup e Cancellazione",
          paragraphs: [
            "Budget Force 365 utilizza log tecnici e diagnostici per garantire la sicurezza, rilevare errori e mantenere il regolare funzionamento dell'app. I tempi di conservazione dipendono dal tipo di dato, dal fornitore e dalle impostazioni applicabili, limitatamente a quanto necessario per la finalità o per obblighi di legge.",
            "I dati attivi restano su Supabase fino alla cancellazione manuale o dell'account in `Impostazioni → Account ed eliminazione`.",
          ],
          bullets: [
            "Log della piattaforma Supabase (Auth, PostgreSQL, API ed Edge Functions): Gestiti secondo le policy operative di Supabase; la cancellazione rimuove utente Auth e dati applicativi, mentre i log piattaforma restano soggetti al fornitore.",
            "Cloudflare Worker (`budgetflows`): Diagnostica secondo policy Cloudflare; finestre di sicurezza in memoria scadono automaticamente dopo 60 secondi (limiti IP/utente) e 5 minuti (throttling auth falliti e cache `request_id`).",
            "Registri OCR e IA: Le tabelle per utente (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) gestiscono crediti giornalieri UTC cumulabili e limiti mensili (senza riporto) e vengono eliminate alla chiusura dell'account; i contatori globali aggregati non personali (`ocr_global_usage_counters`) restano per i limiti di servizio.",
            "Audit amministrativo e cancellazione: `admin_audit_logs` non ha scadenza automatica ma anonimizza i dati personali alla cancellazione account. `account_deletion_requests` (incluso blocco di 15 minuti) viene eliminata al completamento, e `account_deletion_logs` conserva un hash HMAC-SHA256 irreversibile privo di dati personali.",
            "Backup cifrati GitHub Actions e copie scaricate: Gli artefatti cifrati AES-256-GCM su GitHub Actions (`budget-force-365-supabase-backup`) scadono automaticamente dopo 7 giorni (`retention-days: 7`). Le copie esistenti non vengono rimosse istantaneamente alla cancellazione di un account; backup scaricati localmente o su Google Drive (`appDataFolder`) restano sotto il tuo controllo.",
          ],
        },
        {
          id: "rights",
          heading: "9. Diritti dell'Interessato e Autorità di Controllo",
          paragraphs: [
            "Accesso, rettifica, esportazione (JSON/CSV), limitazione, opposizione ed eliminazione permanente in `Impostazioni → Account ed eliminazione` o scrivendo a Vasil Varshilov a vasil.varshilov@yahoo.com.",
            "Hai inoltre diritto di reclamo alla tua autorità locale UE/SEE o all'autorità bulgara: Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), sito web: https://cpdp.bg/, email: kzld@cpdp.bg, indirizzo: 2 Prof. Tsvetan Lazarov Blvd., 1592 Sofia, Bulgaria. Nota: Questo è l'indirizzo dell'autorità di controllo bulgara, non dell'operatore.",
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
            "HTTPS, PostgreSQL RLS, verifica JWT su ogni richiesta OCR, limiti tecnici, cifratura AES-256-GCM per i backup e riautenticazione prima della cancellazione account.",
          ],
        },
        {
          id: "changes",
          heading: "12. Aggiornamenti",
          paragraphs: ["Questa revisione approvata è datata 18 dicembre 2026 (`2026-12-18`). Eventuali modifiche future aggiornano versione e data nell'app."],
        },
      ],
    },
    terms: {
      title: "Termini di Servizio",
      subtitle: "Budget Force 365 — Servizio Gratuito e Supporto Volontario",
      effectiveLabel: "Ultimo aggiornamento",
      versionLabel: "Versione",
      placeholderBanner:
        "Avviso operatore e servizio: Budget Force 365 è offerto gratuitamente da Vasil Varshilov (persona fisica, Plovdiv, Bulgaria, Unione Europea; nessuna società registrata). Contatto: vasil.varshilov@yahoo.com (aggiornato il 18 dicembre 2026).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Accettazione e Dati dell'Operatore",
          paragraphs: [
            "Registrandoti, selezionando la casella di consenso o continuando a usare Budget Force 365 accetti questi Termini (Versione 2.0-community) e l'Informativa Privacy.",
            "Operatore: Vasil Varshilov (Persona Fisica), con sede a Plovdiv, Bulgaria, Unione Europea. Email: vasil.varshilov@yahoo.com. Nessuna società registrata né partita IVA. Nessun indirizzo di residenza privato è pubblicato sul sito web.",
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
          paragraphs: ["L'utente è responsabile delle proprie credenziali e sessione Google. Segnala accessi non autorizzati a vasil.varshilov@yahoo.com."],
        },
        {
          id: "free-service",
          heading: "5. Servizio Gratuito e Funzionalità Incluse",
          paragraphs: [
            "Budget Force 365 è fornito gratuitamente.",
            "Tutte le funzionalità attuali sono disponibili senza pagamenti obbligatori, nei limiti tecnici delle risorse: budget, spese, entrate, risparmi, calendario/analisi, sync Supabase, Inventario e IA, Chat IA, import/export, backup Google Drive (`appDataFolder`) e OCR Gemini.",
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
            "La finestra opzionale «Supportami!» collega a Revolut (`https://revolut.me/vasilvarshilov`, `@vasilvarshilov`) per chi desidera contribuire volontariamente allo sviluppo.",
          ],
          bullets: [
            "Il supporto è facoltativo, indipendente dall'accesso e non richiesto per usare l'app.",
            "Non è ricorrente per impostazione predefinita e non crea abbonamenti o pagamenti automatici.",
            "Non acquista funzionalità aggiuntive, non aumenta quote OCR/IA e non offre accesso prioritario.",
            "È supporto finanziario volontario, non una donazione benefica fiscalmente deducibile.",
            "Non garantisce funzionalità future né continuità ininterrotta del servizio.",
            "Il link esterno porta su Revolut secondo i termini di Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Limiti Tecnici di Risorse e OCR",
          paragraphs: [
            "La scansione scontrini con Gemini (crediti giornalieri UTC cumulabili con limite mensile e soglie globali) è soggetta a limiti tecnici d'uso.",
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
          paragraphs: ["Eliminazione irreversibile in `Impostazioni → Account ed eliminazione` previa riautenticazione. Profilo, dati finanziari, inventario, file e log d'uso Supabase vengono eliminati; backup Google Drive o locali restano sotto il tuo controllo e gli artefatti GitHub Actions scadono dopo 7 giorni."],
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
          heading: "17. Legge Applicabile e Giurisdizione",
          paragraphs: [
            "I presenti Termini di Servizio sono regolati dalle leggi della Repubblica di Bulgaria.",
            "L'operatore di Budget Force 365 ha sede a Plovdiv, Bulgaria.",
            "Eventuali controversie saranno risolte dai tribunali competenti secondo la legge applicabile, senza limitare i diritti inderogabili dei consumatori.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Modifiche",
          paragraphs: ["Aggiornamenti tramite nuova versione (`2.0-community` o successiva) senza sovrascrivere i consensi precedenti. Revisione datata 18 dicembre 2026 (`2026-12-18`)."],
        },
        {
          id: "contact",
          heading: "19. Contatti Legali",
          paragraphs: ["Per comunicazioni legali, supporto e richieste: Vasil Varshilov, Plovdiv, Bulgaria, email: vasil.varshilov@yahoo.com."],
        },
      ],
    },
  },
  pt: {
    privacy: {
      title: "Política de Privacidade",
      subtitle: "Budget Force 365 — Finanças pessoais gratuitas, inventário e sincronização na nuvem",
      effectiveLabel: "Última atualização",
      versionLabel: "Versão",
      placeholderBanner:
        "Aviso do Operador e Serviço: O Budget Force 365 é desenvolvido e operado por uma pessoa singular (Vasil Varshilov, Plovdiv, Bulgária, União Europeia; não existe empresa registada). Todas as funcionalidades atuais são gratuitas, sujeitas a limites técnicos de recursos. Contacto: vasil.varshilov@yahoo.com (atualizado em 18 de dezembro de 2026).",
      sections: [
        {
          id: "controller",
          heading: "1. Responsável pelo Tratamento e Contacto",
          paragraphs: [
            "O Budget Force 365 é desenvolvido e operado por Vasil Varshilov enquanto Pessoa Singular / Operador Individual estabelecido em Plovdiv, Bulgária, União Europeia. Não existe sociedade comercial nem número de IVA.",
            "Contacto de correspondência e privacidade: Vasil Varshilov, Plovdiv, Bulgária — Email: vasil.varshilov@yahoo.com. Por se tratar de pessoa singular, não é publicada morada residencial privada no site. Este email recebe pedidos de privacidade, direitos RGPD, eliminação de conta, apoio, sugestões e comunicações legais. EPD/DPO: Não aplicável.",
          ],
        },
        {
          id: "scope",
          heading: "2. Âmbito e Arquitetura",
          paragraphs: [
            "Explica o tratamento de dados na aplicação gratuita hospedada no GitHub Pages, autenticação Supabase Auth (email ou Google Login), sincronização Supabase PostgreSQL e Cloud Storage, cópia opcional Google Drive, OCR via Cloudflare Worker (`budgetflows`) e Google Gemini API, e na ligação externa opcional à Revolut.",
          ],
        },
        {
          id: "data-collected",
          heading: "3. Categorias de Dados",
          paragraphs: ["Tratamos apenas os dados necessários às funcionalidades usadas por si:"],
          bullets: [
            "Conta: Email, nome de exibição, método de entrada (palavra-passe ou Google OAuth), função interna e versão/data e histórico de aceitação dos Termos.",
            "Finanças: Orçamentos, receitas, despesas, poupanças, recorrências, listas de compras, cálculos de eletricidade e notificações.",
            "Inventário Doméstico: Artigos, divisões, categorias, compras, garantias e fotografias no Supabase Cloud Storage.",
            "Recibos, OCR e IA: Imagens enviadas, itens extraídos, consultas IA e `request_id` para limites técnicos e idempotência.",
            "Armazenamento local e segurança: `localStorage`/`sessionStorage` para cache offline e preferências, além de registos técnicos de uso, taxa, segurança e auditoria no Supabase e Cloudflare Worker.",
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
            "GitHub Pages e GitHub Actions: Alojamento estático e fluxos manuais de cópia de segurança encriptada armazenados temporariamente como artefactos encriptados.",
            "Supabase (Auth, PostgreSQL, Cloud Storage): Contas, dados protegidos por RLS, registos técnicos OCR/IA, auditoria administrativa e anexos.",
            "Cloudflare Worker (`budgetflows`): Valida JWT Supabase, verifica créditos técnicos OCR e limites globais, aplica controlo em memória e encaminha recibos para o Google Gemini sem expor chaves no navegador.",
            "Google Gemini API: Extração estruturada de recibos e consultas IA.",
            "Google Drive API (Opcional): Cópias apenas na pasta oculta `appDataFolder` do seu Google Drive.",
            "Revolut (Apoio Voluntário Opcional): O apoio via Revolut (`revolut.me/vasilvarshilov`) é opcional e independente do acesso. Ao abrir a ligação ou ler o código QR, sai do Budget Force 365 para a Revolut; o Budget Force 365 não recolhe nem guarda dados de cartões ou contas bancárias.",
          ],
        },
        {
          id: "no-trackers",
          heading: "6. Sem Rastreadores Publicitários",
          paragraphs: [
            "O Budget Force 365 não inclui Google Analytics, Meta Pixel, Mixpanel nem SDKs de publicidade.",
            "`localStorage` e `sessionStorage` destinam-se apenas localmente a cache offline, preferências e sessão até remoção manual ou ao terminar sessão/eliminar conta.",
          ],
        },
        {
          id: "international-transfers",
          heading: "7. Região da Base de Dados e Transferências Internacionais",
          paragraphs: [
            "A base de dados principal do Budget Force 365 está alojada através do Supabase na região West EU (Irlanda), União Europeia (AWS `eu-west-1`).",
            "Esta localização na UE aplica-se apenas à base de dados principal Supabase. Outros serviços — como a rede global Cloudflare (`budgetflows` Worker), Google APIs (Gemini, Google OAuth, Google Drive opcional), GitHub (Pages e artefactos encriptados GitHub Actions) e Revolut (se aberto voluntariamente) — operam globalmente ou podem envolver tratamento fora da Bulgária e do EEE.",
            "Quaisquer transferências fora do EEE por estes fornecedores regem-se pelos mecanismos de salvaguarda, decisões de adequação e termos contratuais de cada fornecedor.",
          ],
        },
        {
          id: "retention",
          heading: "8. Conservação, Registos Técnicos, Cópias e Eliminação",
          paragraphs: [
            "O Budget Force 365 utiliza registos técnicos e de diagnóstico para garantir a segurança, detetar erros e manter o funcionamento normal da aplicação. Os prazos de conservação dependem do tipo de informação, do fornecedor e das definições aplicáveis, conservando-se apenas pelo tempo necessário à finalidade ou ao cumprimento de obrigação legal.",
            "Os dados ativos permanecem no Supabase até à eliminação manual ou da conta em `Definições → Conta e eliminação`.",
          ],
          bullets: [
            "Registos da plataforma Supabase (Auth, PostgreSQL, API e Edge Functions): Geridos segundo as definições operacionais da Supabase; ao eliminar a conta são apagados o utilizador Auth e os dados da aplicação, enquanto os registos da plataforma seguem a retenção do fornecedor.",
            "Cloudflare Worker (`budgetflows`): Diagnósticos segundo políticas da Cloudflare; janelas em memória expiram automaticamente após 60 segundos (limites IP/utilizador) e 5 minutos (bloqueio de falhas auth e cache `request_id`).",
            "Registos OCR e IA: Os registos por utilizador (`feature_usage_logs`, `community_ocr_daily_usage`, `community_ocr_monthly_usage`, `usage_stats`) aplicam créditos diários UTC acumuláveis e limites mensais (sem transição entre meses) e são apagados ao eliminar a conta; os contadores globais agregados não pessoais (`ocr_global_usage_counters`) mantêm-se para os limites do serviço.",
            "Auditoria administrativa e eliminação: `admin_audit_logs` não expira automaticamente, mas anonimiza os dados pessoais ao eliminar a conta. `account_deletion_requests` (incluindo bloqueio de 15 minutos) é apagada na conclusão, e `account_deletion_logs` mantém um hash HMAC-SHA256 irreversível sem dados pessoais.",
            "Cópias encriptadas no GitHub Actions e cópias descarregadas: Os artefactos encriptados AES-256-GCM no GitHub Actions (`budget-force-365-supabase-backup`) têm expiração automática configurada de 7 dias (`retention-days: 7`). As cópias existentes não são apagadas imediatamente quando uma conta é eliminada; cópias descarregadas localmente ou no Google Drive (`appDataFolder`) permanecem sob o seu controlo.",
          ],
        },
        {
          id: "rights",
          heading: "9. Os Seus Direitos e Autoridade de Controlo",
          paragraphs: [
            "Acesso, retificação, portabilidade (JSON/CSV), limitação, oposição e eliminação definitiva em `Definições → Conta e eliminação` ou junto de Vasil Varshilov via vasil.varshilov@yahoo.com.",
            "Tem ainda o direito de apresentar reclamação junto da sua autoridade local da UE/EEE ou da autoridade búlgara: Commission for Personal Data Protection (CPDP / Комисия за защита на личните данни), website: https://cpdp.bg/, email: kzld@cpdp.bg, morada: 2 Prof. Tsvetan Lazarov Blvd., 1592 Sófia, Bulgária. Nota: Esta é a morada da autoridade de controlo búlgara e não do programador.",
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
            "Encriptação HTTPS, políticas RLS PostgreSQL, validação JWT em cada OCR, limites técnicos, encriptação AES-256-GCM nas cópias e reautenticação obrigatória antes de apagar a conta.",
          ],
        },
        {
          id: "changes",
          heading: "12. Alterações",
          paragraphs: ["Esta revisão aprovada tem a data de 18 de dezembro de 2026 (`2026-12-18`). Atualizações futuras refletem-se na versão e data apresentadas na aplicação."],
        },
      ],
    },
    terms: {
      title: "Termos de Serviço",
      subtitle: "Budget Force 365 — Serviço Gratuito e Apoio Voluntário",
      effectiveLabel: "Última atualização",
      versionLabel: "Versão",
      placeholderBanner:
        "Aviso do operador e serviço: O Budget Force 365 é disponibilizado gratuitamente por Vasil Varshilov (pessoa singular, Plovdiv, Bulgária, União Europeia; sem empresa registada). Contacto: vasil.varshilov@yahoo.com (atualizado em 18 de dezembro de 2026).",
      sections: [
        {
          id: "acceptance",
          heading: "1. Aceitação e Dados do Operador",
          paragraphs: [
            "Ao registar-se, assinalar a caixa de consentimento ou continuar a utilizar o Budget Force 365, aceita estes Termos (Versão 2.0-community) e a Política de Privacidade.",
            "Operador: Vasil Varshilov (Pessoa Singular), estabelecido em Plovdiv, Bulgária, União Europeia. Contacto: vasil.varshilov@yahoo.com. Não existe empresa registada nem número de IVA. Nenhuma morada residencial privada é publicada neste website.",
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
          paragraphs: ["É responsável pela proteção das suas credenciais e sessão Google. Comunique acessos indevidos para vasil.varshilov@yahoo.com."],
        },
        {
          id: "free-service",
          heading: "5. Serviço Gratuito e Funcionalidades Incluídas",
          paragraphs: [
            "O Budget Force 365 é fornecido gratuitamente.",
            "Todas as funcionalidades atuais estão disponíveis sem pagamento obrigatório, sujeitas a limites técnicos razoáveis de recursos: orçamentos, despesas, receitas, poupanças, calendário/análises, sincronização Supabase, Inventário e IA, Chat IA, importação/exportação, cópia Google Drive (`appDataFolder`) e OCR Gemini.",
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
            "A janela opcional «Apoie o projeto!» liga à Revolut (`https://revolut.me/vasilvarshilov`, `@vasilvarshilov`) para quem desejar contribuir voluntariamente.",
          ],
          bullets: [
            "O apoio é facultativo, independente do acesso e não é necessário para utilizar a aplicação.",
            "Não é recorrente por omissão e não cria subscrições nem cobranças automáticas.",
            "Não compra funcionalidades adicionais, não aumenta quotas OCR/IA nem concede acesso prioritário.",
            "É apoio financeiro voluntário e não um donativo de caridade fiscalmente dedutível.",
            "Não garante funcionalidades futuras nem disponibilidade ininterrupta.",
            "A ligação externa encaminha para a Revolut ao abrigo dos termos da Revolut.",
          ],
        },
        {
          id: "technical-limits",
          heading: "7. Limites Técnicos de Recursos e OCR",
          paragraphs: [
            "A leitura de recibos com Gemini (créditos diários UTC acumuláveis com limite mensal e limites globais) está sujeita a limites técnicos de utilização.",
            "Estes limites protegem a disponibilidade do serviço e previnem consumo excessivo de API; não são restrições comerciais de subscrição.",
          ],
        },
        {
          id: "ocr-limits",
          heading: "8. Limites de OCR e IA",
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
          paragraphs: ["Eliminação irreversível em `Definições → Conta e eliminação` após reautenticação. Perfil, dados financeiros, inventário, ficheiros e registos de utilização Supabase são apagados; cópias no Google Drive ou locais permanecem sob o seu controlo e os artefactos GitHub Actions expiram em 7 dias."],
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
          heading: "17. Lei Aplicável e Jurisdição",
          paragraphs: [
            "Estes Termos de Serviço são regidos pelas leis da República da Bulgária.",
            "O operador do Budget Force 365 está estabelecido em Plovdiv, Bulgária.",
            "Quaisquer litígios serão resolvidos pelos tribunais competentes de acordo com a legislação aplicável, sem limitar quaisquer direitos imperativos do consumidor.",
          ],
        },
        {
          id: "modifications",
          heading: "18. Alterações",
          paragraphs: ["Atualizações refletidas por nova versão (`2.0-community` ou posterior) sem sobrescrever consentimentos anteriores. Revisão datada de 18 de dezembro de 2026 (`2026-12-18`)."],
        },
        {
          id: "contact",
          heading: "19. Contacto Legal",
          paragraphs: ["Para avisos legais, suporte e questões: Vasil Varshilov, Plovdiv, Bulgária, email: vasil.varshilov@yahoo.com."],
        },
      ],
    },
  },
};
