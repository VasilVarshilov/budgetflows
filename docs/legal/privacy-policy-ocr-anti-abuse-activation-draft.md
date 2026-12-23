# Privacy Policy — Proposed Activation-Ready Wording (All 7 Languages)

> **Status:** `CONTROLLER APPROVED (2026-12-23) — INTEGRATED INTO SOURCE (PENDING MANUAL DEPLOY & pg_cron VERIFICATION)`  
> **Live App State:** Approved wording (adjusted so it does **not** falsely claim `pg_cron` automated cleanup is already running) has been integrated into `client/src/components/legal/legalContentPrimary.ts` and `client/src/components/legal/legalContentRomance.ts` with `PRIVACY_POLICY_LAST_UPDATED_DATE = "2026-12-23"`. Terms of Service remain unchanged (`CURRENT_TERMS_VERSION = "2.0-community"`, `LEGAL_LAST_UPDATED_DATE = "2026-12-20"`).  
> **Effective Date Approved by Controller:** `2026-12-23` *(not external legal certification or regulatory approval).*  
> **Important Disclosure Rule:** Migrations `021`–`025` have **NOT** been executed and `pg_cron` automated cleanup (`02:15 UTC` / `02:25 UTC`) is **NOT** yet enabled or verified. Enforcement must **not** run until `pg_cron` is enabled and verified in production.

---

## Metadata Recommendation (`legalTypes.ts` + `LegalDocumentModal.tsx`)
Currently, `LEGAL_LAST_UPDATED_DATE` (`"2026-12-20"`) is **shared** by both Privacy Policy and Terms of Service in `LegalDocumentModal.tsx` (lines 175 & 179). At activation time:
- Add a separate `PRIVACY_POLICY_LAST_UPDATED_DATE = "<APPROVED_PRIVACY_POLICY_DATE>"` constant.
- Render `doc === "privacy" ? PRIVACY_POLICY_LAST_UPDATED_DATE : LEGAL_LAST_UPDATED_DATE` in `LegalDocumentModal.tsx`.
- Keep `CURRENT_TERMS_VERSION = "2.0-community"` and all Terms acceptance logic **unchanged**.

---

## 1. English (`en`)

- **Section 3 (`data-collected`) bullet:**
  > OCR Anti-Abuse Data (Pseudonymized Personal Data): Limited pseudonymized records are processed to prevent quota resets across account deletion and re-registration: a keyed HMAC-SHA256 identifier derived from the normalized email address (pseudonymized personal data under GDPR, not anonymous), key version, UTC accounting month, original eligible earning day, monthly consumed OCR count, expiration and internal update timestamps, and temporary request-to-identity bindings for secure failure refunds. These anti-abuse records do not store plaintext email addresses, names, receipt images or contents, financial transactions, IP addresses, or device fingerprints (which are processed only where separately described above).

- **Section 4 (`purposes-legal-bases`) Art. 6(1)(f) bullet:**
  > Legitimate Interests (Art. 6(1)(f)): Protecting the Cloudflare Worker OCR endpoint against automated abuse, enforcing technical OCR limits and IP/user rate limits, preventing duplicate quota consumption, maintaining security/audit integrity (including pseudonymized deletion audit records), preventing repeated allocation of already consumed monthly OCR credits, protecting shared Free Community service capacity, reducing unfair exhaustion of global OCR limits, and helping control resource-intensive AI processing costs.

- **Section 8 (`retention`) anti-abuse bullet:**
  > OCR Anti-Abuse Records & Account Deletion Continuity: A minimal pseudonymized record (keyed HMAC-SHA256 email identifier — pseudonymized personal data, not anonymous) and temporary refund binding are retained only until the end of the current UTC calendar month plus a 24-hour technical buffer for legitimate failed-scan refunds. For example, a record from December remains relevant until December 31 at 23:59:59 UTC, becomes inactive for credit calculations on January 1 at 00:00 UTC, and reaches technical expiration on January 2 at 00:00 UTC. Physical deletion runs on a daily scheduled cleanup task at 02:15 UTC (meaning deletion may occur approximately 2 hours and 15 minutes after technical expiration rather than exactly at 00:00 UTC), with expired cryptographic key finalization running separately at 02:25 UTC. Refund bindings are removed immediately upon a successful refund, while bindings for non-refunded/successful OCR scans may remain temporarily until monthly expiration and scheduled cleanup (without storing plaintext email addresses or receipt contents). When you delete your account, your Auth account, financial data, inventory, and normal per-account OCR usage records are deleted under the existing process, while a minimal pseudonymized anti-abuse record may remain temporarily until scheduled deletion after expiration. Re-registering with the same email during the same UTC month does not reset already consumed OCR credits; users are not permanently banned and continue earning new legitimate credits on subsequent UTC days. Google Drive backups are unaffected.

- **Section 8 (`retention`) Account Deletion Flow bullet adjustment:**
  > Replace `"(once activated) the temporary pseudonymized anti-abuse record until monthly expiration"` with `"the temporary pseudonymized anti-abuse record until scheduled deletion after monthly expiration"`.

- **Section 12 (`changes`):**
  > We may update this Privacy Policy to reflect operational, technical, or legal updates. This approved revision is dated `<APPROVED_PRIVACY_POLICY_DATE>`. Material future updates will update the effective revision date inside the application.

---

## 2. Bulgarian (`bg`)

- **Section 3 (`data-collected`) bullet:**
  > Данни за защита срещу злоупотреби с OCR квоти (Псевдонимизирани лични данни): Обработват се ограничени псевдонимизирани данни с цел предотвратяване на нулирането на изразходваните OCR кредити при изтриване и повторна регистрация: HMAC-SHA256 идентификатор с ключ, извлечен от нормализирания имейл адрес (това са псевдонимизирани лични данни по GDPR, а не анонимни), версия на ключа, UTC календарен месец, първоначален допустим ден за натрупване, месечен брой изразходвани OCR кредити, срокове за изтичане и вътрешно обновяване, както и временно обвързване на заявката за сигурно възстановяване при неуспех. В тези записи не се съхраняват имейл адреси в чист вид, имена, снимки или съдържание на бележки, финансови транзакции, IP адреси или отпечатъци на устройства.

- **Section 4 (`purposes-legal-bases`) Art. 6(1)(f) bullet:**
  > Легитимен интерес (чл. 6, пар. 1, б. „е“): Защита на Cloudflare Worker от автоматизирани злоупотреби, прилагане на технически OCR лимити и IP/потребителско ограничаване, предотвратяване на дублирани заявки, поддържане на одитната цялост (включително псевдонимизирани записи за изтриване), предотвратяване на повторното предоставяне на вече изразходвани месечни OCR кредити, защита на споделения капацитет на безплатната услуга, ограничаване на нелоялното изчерпване на глобалните лимити и подпомагане на контрола върху разходите за ресурсоемка AI обработка.

- **Section 8 (`retention`) anti-abuse bullet:**
  > Записи за защита срещу злоупотреби с OCR кредити и изтриване на акаунт: Минимален псевдонимизиран запис (HMAC-SHA256 идентификатор — псевдонимизирани лични данни, а не анонимни) и временно обвързване за възстановяване при неуспешно сканиране се съхраняват само до края на текущия UTC календарен месец плюс 24-часов технически буфер. Например запис от декември остава относим до 31 декември 23:59:59 UTC, става неактивен за изчисления на 1 януари 00:00 UTC и достига технически срок на изтичане на 2 януари 00:00 UTC. Физическото изтриване се извършва чрез ежедневна планирана задача в 02:15 UTC (което означава, че изтриването може да настъпи приблизително 2 часа и 15 минути след техническото изтичане, а не точно в 00:00 UTC), а отделната финализация на изтеклите криптографски ключове се изпълнява в 02:25 UTC. Обвързванията се премахват незабавно при успешно възстановяване на кредит, докато обвързванията за невъзстановени/успешни OCR сканирания може да останат временно до месечното изтичане и планираното физическо изтриване (без съхраняване на имейл в чист вид или съдържание на бележки). При изтриване на акаунт вашият профил в Supabase Auth, финансовите данни, инвентарът и стандартните индивидуални записи за OCR употреба се изтриват по съществуващия ред, като минимален псевдонимизиран запис може временно да остане до планираното му изтриване след изтичане. Повторната регистрация със същия имейл през същия UTC месец не нулира вече изразходваните OCR кредити, без потребителят да бъде трайно блокиран, като новите законни кредити продължават да се натрупват в следващите UTC дни. Архивирането в Google Drive не се засяга.

- **Section 8 (`retention`) Account Deletion Flow bullet adjustment:**
  > Replace `"(след активиране) временния псевдонимизиран запис срещу злоупотреби до месечното му изтичане"` with `"временния псевдонимизиран запис срещу злоупотреби до планираното му изтриване след месечното изтичане"`.

- **Section 12 (`changes`):**
  > Можем да актуализираме тази Политика за поверителност при технически, оперативни или правни промени. Настоящата одобрена редакция е от `<APPROVED_PRIVACY_POLICY_DATE>`. При последващи промени актуализираме датата на ревизия в приложението.

---

## 3. German (`de`)

- **Section 3 (`data-collected`) bullet:**
  > OCR-Missbrauchsschutzdaten (Pseudonymisierte personenbezogene Daten): Es werden begrenzte pseudonymisierte Daten verarbeitet, um ein Zurücksetzen verbrauchter OCR-Guthaben durch Kontolöschung und Neuregistrierung zu verhindern: eine schlüsselbasierte HMAC-SHA256-Kennung aus der normalisierten E-Mail-Adresse (gemäß DSGVO pseudonymisierte, nicht anonyme Daten), Schlüsselversion, UTC-Abrechnungsmonat, ursprünglicher Starttag der Guthabenansammlung, monatlich verbrauchte OCR-Anzahl, Ablauf- und Aktualisierungszeitstempel sowie vorübergehende Anfrage-Zuordnungen für sichere Erstattungen bei Fehlern. Klartext-E-Mail-Adressen, Namen, Belegbilder oder -inhalte, Finanztransaktionen, IP-Adressen oder Geräte-Fingerabdrücke werden in diesen Schutzdatensätzen nicht gespeichert.

- **Section 4 (`purposes-legal-bases`) Art. 6(1)(f) bullet:**
  > Berechtigtes Interesse (Art. 6 Abs. 1 lit. f): Schutz des OCR-Workers vor Missbrauch, technische Nutzungslimits, IP-/Nutzer-Rate-Limiting, Sicherheits-/Löschprotokolle (einschließlich pseudonymisierter Löschprotokolle), Verhinderung der erneuten Zuweisung bereits verbrauchter monatlicher OCR-Guthaben, Schutz gemeinsamer Kapazitäten der kostenlosen Community-Nutzung, Begrenzung einer unfairen Erschöpfung globaler OCR-Limits und Kostenkontrolle für ressourcenintensive KI-Verarbeitung.

- **Section 8 (`retention`) anti-abuse bullet:**
  > OCR-Missbrauchsschutz-Datensätze & Kontolöschung: Ein minimaler pseudonymisierter Datensatz (HMAC-SHA256-E-Mail-Kennung — pseudonymisierte personenbezogene Daten, nicht anonym) sowie eine vorübergehende Erstattungszuordnung werden nur bis zum Ende des laufenden UTC-Kalendermonats zuzüglich 24 Stunden technischer Pufferzeit für berechtigte Fehlererstattungen gespeichert. Beispiel: Ein Eintrag aus Dezember bleibt bis 31. Dezember 23:59:59 UTC relevant, wird am 1. Januar 00:00 UTC inaktiv und erreicht am 2. Januar 00:00 UTC sein technisches Ablaufdatum. Die physische Löschung erfolgt durch einen täglichen geplanten Bereinigungslauf um 02:15 UTC (sodass die Löschung etwa 2 Stunden und 15 Minuten nach dem technischen Ablaufdatum erfolgen kann und nicht exakt um 00:00 UTC); die getrennte Finalisierung abgelaufener kryptografischer Schlüssel läuft um 02:25 UTC. Erstattungszuordnungen werden bei erfolgreicher Erstattung sofort gelöscht; Zuordnungen für nicht erstattete/erfolgreiche OCR-Scans können vorübergehend bis zum monatlichen Ablauf und der geplanten physischen Löschung verbleiben (ohne Klartext-E-Mail oder Beleginhalte). Bei einer Kontolöschung werden Konto, Finanzdaten, Inventar und reguläre nutzerbezogene OCR-Nutzungsdaten wie bisher entfernt; ein minimaler pseudonymisierter Schutzdatensatz kann vorübergehend bis zur geplanten Löschung nach Ablauf verbleiben. Eine Neuregistrierung mit derselben E-Mail im selben UTC-Monat setzt bereits verbrauchte OCR-Guthaben nicht zurück; Nutzer werden nicht dauerhaft gesperrt und erhalten an den folgenden UTC-Tagen regulär neue Guthaben. Google-Drive-Backups bleiben unberührt.

- **Section 12 (`changes`):**
  > Diese geprüfte Fassung trägt das Datum `<APPROVED_PRIVACY_POLICY_DATE>`. Künftige Änderungen aktualisieren die Versionskennung und das Revisionsdatum in der App.

---

## 4. Spanish (`es`)

- **Section 3 (`data-collected`) bullet:**
  > Datos contra abuso de cuotas OCR (datos personales seudonimizados): Se tratan datos seudonimizados limitados para evitar reinicios de créditos OCR mediante borrado y nuevo registro: un identificador HMAC-SHA256 con clave derivado del correo normalizado (datos personales seudonimizados conforme al RGPD, no anónimos), versión de clave, mes contable UTC, día inicial elegible, consumo mensual de OCR, fechas de caducidad y actualización, y vinculaciones temporales de solicitud para reembolsos seguros. No se guardan correos en texto claro, nombres, imágenes ni contenido de recibos, transacciones financieras, direcciones IP ni huellas de dispositivo.

- **Section 4 (`purposes-legal-bases`) Art. 6.1.f bullet:**
  > Interés legítimo (Art. 6.1.f): Protección del Worker OCR frente a abusos, límites técnicos de uso, límites de tasa, registros de seguridad/eliminación seudonimizados, evitar la reasignación repetida de créditos OCR mensuales ya consumidos, proteger la capacidad compartida del servicio gratuito, reducir el agotamiento injusto de los límites globales y ayudar a controlar los costes de procesamiento de IA.

- **Section 8 (`retention`) anti-abuse bullet:**
  > Registros contra abuso OCR y continuidad tras eliminación: Un registro seudonimizado mínimo (identificador HMAC-SHA256 del correo — datos personales seudonimizados, no anónimos) y una vinculación temporal de reembolso se conservan solo hasta el final del mes calendario UTC en curso más un margen técnico de 24 horas para reembolsos legítimos por fallos. Por ejemplo, un registro de diciembre sigue vigente hasta el 31 de diciembre a las 23:59:59 UTC, queda inactivo el 1 de enero a las 00:00 UTC y alcanza su caducidad técnica el 2 de enero a las 00:00 UTC. La eliminación física se ejecuta mediante una tarea programada diaria a las 02:15 UTC (por lo que puede producirse aproximadamente 2 horas y 15 minutos después de la caducidad técnica, no exactamente a las 00:00 UTC), y la finalización independiente de claves criptográficas caducadas se ejecuta a las 02:25 UTC. La vinculación se borra de inmediato tras un reembolso válido; las vinculaciones de escaneos OCR correctos o no reembolsados pueden permanecer temporalmente hasta la caducidad mensual y la eliminación física programada (sin correos en texto claro ni contenido de recibos). Al eliminar la cuenta se suprimen la cuenta Auth, los datos financieros, el inventario y los registros normales de uso OCR, mientras que un registro seudonimizado mínimo puede permanecer temporalmente hasta su eliminación programada tras la caducidad. Volver a registrarse con el mismo correo durante el mismo mes UTC no reinicia créditos ya consumidos; no hay bloqueo permanente y los usuarios siguen acumulando nuevos créditos en días UTC posteriores. Las copias de Google Drive no se ven afectadas.

- **Section 12 (`changes`):**
  > Esta revisión aprobada tiene fecha `<APPROVED_PRIVACY_POLICY_DATE>`. Cualquier actualización futura actualizará la versión y la fecha mostradas en la aplicación.

---

## 5. French (`fr`)

- **Section 3 (`data-collected`) bullet:**
  > Données contre l'abus de quotas OCR (données personnelles pseudonymisées) : Un enregistrement pseudonymisé limité est traité pour éviter la réinitialisation des crédits OCR après suppression et réinscription : un identifiant HMAC-SHA256 avec clé dérivé de l'e-mail normalisé (données personnelles pseudonymisées selon le RGPD, non anonymes), version de clé, mois comptable UTC, jour initial d'éligibilité, consommation mensuelle OCR, dates d'expiration et de mise à jour, ainsi qu'un lien temporaire de requête pour des remboursements sécurisés. Aucune adresse e-mail en clair, nom, image ou contenu de reçu, transaction financière, adresse IP ni empreinte d'appareil n'y est stocké.

- **Section 4 (`purposes-legal-bases`) Art. 6(1)(f) bullet:**
  > Intérêt légitime (art. 6(1)(f)) : Sécurisation du Worker OCR, limites techniques et de débit, journaux de suppression pseudonymisés, prévention de la réallocation répétée de crédits OCR mensuels déjà consommés, protection de la capacité partagée gratuite, réduction de l'épuisement injuste des limites globales et maîtrise des coûts de traitement IA.

- **Section 8 (`retention`) anti-abuse bullet:**
  > Enregistrements contre l'abus OCR et suppression de compte : Un enregistrement pseudonymisé minimal (identifiant HMAC-SHA256 d'e-mail — données personnelles pseudonymisées, non anonymes) et un lien temporaire de remboursement sont conservés jusqu'à la fin du mois civil UTC en cours plus 24 heures de marge technique pour les remboursements légitimes. Par exemple, un enregistrement de décembre reste actif jusqu'au 31 décembre à 23:59:59 UTC, devient inactif le 1er janvier à 00:00 UTC et expire techniquement le 2 janvier à 00:00 UTC. La suppression physique s'effectue via une tâche quotidienne planifiée à 02:15 UTC (la suppression peut donc intervenir environ 2 heures et 15 minutes après l'expiration technique, et non exactement à 00:00 UTC), avec une finalisation séparée des clés cryptographiques expirées à 02:25 UTC. Les liens de remboursement sont supprimés immédiatement après remboursement, tandis que les liens liés à des scans OCR réussis ou non remboursés peuvent subsister temporairement jusqu'à l'expiration mensuelle et la suppression physique planifiée (sans e-mail en clair ni contenu de reçu). Lors de la suppression du compte, le compte Auth, les données financières, l'inventaire et les journaux normaux d'usage OCR sont effacés, tandis qu'un enregistrement pseudonymisé minimal peut subsister temporairement jusqu'à sa suppression planifiée après expiration. Se réinscrire avec le même e-mail durant le même mois UTC ne réinitialise pas les crédits déjà consommés ; aucun bannissement permanent n'est appliqué et de nouveaux crédits légitimes s'accumulent les jours UTC suivants. Les sauvegardes Google Drive restent intactes.

- **Section 12 (`changes`):**
  > Cette révision approuvée est datée du `<APPROVED_PRIVACY_POLICY_DATE>`. Toute révision future met à jour la version et la date affichées dans l'application.

---

## 6. Italian (`it`)

- **Section 3 (`data-collected`) bullet:**
  > Dati anti-abuso quote OCR (dati personali pseudonimizzati): Vengono trattati dati pseudonimizzati limitati per impedire l'azzeramento dei crediti OCR tramite cancellazione e nuova registrazione: identificatore HMAC-SHA256 con chiave derivato dall'email normalizzata (dati personali pseudonimizzati ai sensi del GDPR, non anonimi), versione della chiave, mese contabile UTC, giorno iniziale di maturazione, conteggio mensile OCR consumato, date di scadenza e aggiornamento, e associazioni temporanee della richiesta per rimborsi sicuri. Non vengono memorizzati email in chiaro, nomi, immagini o contenuti di scontrini, transazioni finanziarie, indirizzi IP o impronte del dispositivo.

- **Section 4 (`purposes-legal-bases`) Art. 6(1)(f) bullet:**
  > Legittimo interesse (art. 6(1)(f)): Sicurezza Worker OCR, limiti tecnici, rate-limiting, registri di cancellazione pseudonimizzati, prevenzione della riassegnazione ripetuta di crediti OCR mensili già consumati, tutela della capacità condivisa gratuita, riduzione dell'esaurimento improprio dei limiti globali e contenimento dei costi di elaborazione IA.

- **Section 8 (`retention`) anti-abuse bullet:**
  > Registri anti-abuso OCR e cancellazione account: Un registro pseudonimizzato minimo (identificatore HMAC-SHA256 dell'email — dati personali pseudonimizzati, non anonimi) e un'associazione temporanea di rimborso vengono conservati solo fino alla fine del mese solare UTC corrente più un margine tecnico di 24 ore per i rimborsi legittimi. Ad esempio, un registro di dicembre resta attivo fino al 31 dicembre alle 23:59:59 UTC, diventa inattivo il 1° gennaio alle 00:00 UTC e raggiunge la scadenza tecnica il 2 gennaio alle 00:00 UTC. La rimozione fisica avviene tramite un processo giornaliero pianificato alle 02:15 UTC (quindi può verificarsi circa 2 ore e 15 minuti dopo la scadenza tecnica, non esattamente alle 00:00 UTC), mentre la finalizzazione separata delle chiavi crittografiche scadute avviene alle 02:25 UTC. Le associazioni vengono eliminate subito dopo il rimborso, mentre quelle relative a scansioni OCR riuscite o non rimborsate possono restare temporaneamente fino alla scadenza mensile e alla rimozione fisica pianificata (senza email in chiaro o contenuto degli scontrini). Alla chiusura dell'account, l'account Auth, i dati finanziari, l'inventario e i normali log d'uso OCR vengono eliminati, mentre un registro pseudonimizzato minimo può restare temporaneamente fino all'eliminazione pianificata dopo la scadenza. La nuova registrazione con la stessa email nello stesso mese UTC non azzera i crediti già consumati; non vi sono blocchi permanenti e nuovi crediti legittimi maturano nei giorni UTC successivi. I backup su Google Drive restano invariati.

- **Section 12 (`changes`):**
  > Questa revisione approvata è datata `<APPROVED_PRIVACY_POLICY_DATE>`. Eventuali modifiche future aggiornano versione e data nell'app.

---

## 7. Portuguese (`pt`)

- **Section 3 (`data-collected`) bullet:**
  > Dados antiabuso de quotas OCR (dados pessoais pseudonimizados): São tratados dados pseudonimizados limitados para impedir a reposição de créditos OCR através de eliminação e novo registo: identificador HMAC-SHA256 com chave derivado do email normalizado (dados pessoais pseudonimizados nos termos do RGPD, não anónimos), versão da chave, mês contabilístico UTC, dia inicial elegível, consumo mensal OCR, datas de expiração e atualização, e associações temporárias de pedido para reembolsos seguros. Não são guardados emails em texto simples, nomes, imagens ou conteúdos de recibos, transações financeiras, endereços IP nem impressões digitais de dispositivos.

- **Section 4 (`purposes-legal-bases`) Art. 6.º(1)(f) bullet:**
  > Interesse legítimo (art. 6.º(1)(f)): Proteção do Worker OCR, limites técnicos, controlo de taxa, registos de eliminação pseudonimizados, prevenção da reatribuição repetida de créditos OCR mensais já consumidos, proteção da capacidade partilhada gratuita, redução do esgotamento injusto dos limites globais e controlo de custos de processamento de IA.

- **Section 8 (`retention`) anti-abuse bullet:**
  > Registos antiabuso OCR e eliminação de conta: Um registo pseudonimizado mínimo (identificador HMAC-SHA256 de email — dados pessoais pseudonimizados, não anónimos) e uma associação temporária de reembolso são conservados apenas até ao final do mês civil UTC em curso mais uma margem técnica de 24 horas para reembolsos legítimos. Por exemplo, um registo de dezembro mantém-se relevante até 31 de dezembro às 23:59:59 UTC, fica inativo em 1 de janeiro às 00:00 UTC e atinge a expiração técnica em 2 de janeiro às 00:00 UTC. A eliminação física ocorre através de uma tarefa diária agendada às 02:15 UTC (podendo ocorrer aproximadamente 2 horas e 15 minutos após a expiração técnica, e não exatamente às 00:00 UTC), enquanto a finalização separada das chaves criptográficas expiradas ocorre às 02:25 UTC. As associações são removidas imediatamente após um reembolso válido, enquanto as associações de digitalizações OCR bem-sucedidas ou não reembolsadas podem permanecer temporariamente até à expiração mensal e eliminação física agendada (sem email em texto simples nem conteúdo de recibos). Ao eliminar a conta, a conta Auth, os dados financeiros, o inventário e os registos normais de uso OCR são apagados, podendo um registo pseudonimizado mínimo permanecer temporariamente até à eliminação programada após expirar. Novo registo com o mesmo email durante o mesmo mês UTC não repõe créditos já consumidos; não existe bloqueio permanente e novos créditos legítimos acumulam-se nos dias UTC seguintes. As cópias no Google Drive não são afetadas.

- **Section 12 (`changes`):**
  > Esta revisão aprovada tem a data de `<APPROVED_PRIVACY_POLICY_DATE>`. Atualizações futuras refletem-se na versão e data apresentadas na aplicação.

---

## Optional Pre-Activation Alignment Items (Not Yet Applied)
1. **Language bullet parity:** `es`/`fr`/`it`/`pt` Section 8 condense two bullets (`Google Drive (appDataFolder) & Local Browser Storage` and `Account Deletion Flow & Legal Exceptions`) that `en`/`bg`/`de` list separately.
2. **Terms of Service Section 12 (`termination-user`):** Optional note referencing the temporary pseudonymized anti-abuse record (only if you decide to update Terms; otherwise leave `CURRENT_TERMS_VERSION` unchanged).
3. **Existing-user notification:** Before running Migration `024` backfill (which creates HMAC identifiers for active current-month users), consider displaying a one-time non-blocking notice banner or short advance notice pointing to the updated Privacy Policy and Art. 21 right to object.
