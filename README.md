# Tricountz 📊

> 🇫🇷 **Version française ci-dessous** | 🇬🇧 **English version first**

---

## 🇬🇧 English

### What is Tricountz?

**Tricountz** is a free, open-source web application that enhances your [Tricount](https://www.tricount.com/) experience with powerful features that the official app doesn't offer. Simply enter your Tricount code and unlock advanced insights into your shared expenses.

🌐 **Use it now for free:** [https://tricountz.web.app](https://tricountz.web.app)

### ✨ Features

#### 📈 Balance Evolution Chart
Track how each participant's balance evolves over time with an interactive line chart. See at a glance who's been owing money and when.

#### 🔍 Detailed Expense Breakdown
View the exact allocation for each expense - not just who paid, but exactly how much each person owes. Perfect for expenses with custom splits.

#### 👤 Per-Person View
Select any participant to see:
- All expenses they're involved in
- Their running balance after each expense
- Total paid vs. total share
- Impact of each expense on their balance (+/-)

#### 📜 Audit History
Track all changes to your Tricount over time:
- Expenses added, modified, or removed
- Participants added or removed
- Allocation changes
- Automatic daily synchronization

#### 🔎 Search & Filters
- Search expenses by description
- Filter by who paid
- Sort by date or amount

#### 📥 Excel Export
Export all your expenses to Excel with a single click. The file includes dates, descriptions, amounts, payers, and each participant's share - perfect for keeping records or further analysis.

#### 📊 Statistics Dashboard
- Total expenses
- Average per person
- Top contributor
- Payment distribution with progress bars

#### 🌙 Dark Mode
Full dark mode support with system preference detection.

### 🔒 Privacy & Data Storage

- **Your Tricount list is private**: The list of Tricounts you've added is stored locally in your browser - only you know which Tricounts you follow
- **Why we store audit data**: Tricount doesn't offer any change history - you can't see who modified or deleted an expense, which we believe is an essential feature for shared finances. To fill this gap, your Tricount data is synchronized daily in the background on our servers. This allows us to detect and record every change (new expenses, modifications, deletions) even when you're not using the app. Without this server-side storage, we couldn't track changes that happen between your visits
- **Audit data is stored securely**: This data is only accessible if you know the Tricount code (same security model as Tricount itself)
- **No account required**: Just enter your Tricount code
- **Open source**: You can audit the code yourself and verify exactly what data is collected
- **Data deletion**: You can delete all your data anytime directly from the app (click the trash icon → "Delete history"). No need to contact anyone - you're in full control

### 🛠️ Tech Stack

- **Frontend**: Vue.js 3, TypeScript, Tailwind CSS, Chart.js
- **Backend**: Firebase Cloud Functions (Node.js)
- **Database**: Firebase Firestore (for audit history only)
- **Hosting**: Firebase Hosting

### 🚀 Self-Hosting

Want to run your own instance? Clone the repo and:

```bash
# Install dependencies
cd app && npm install
cd ../functions && npm install

# Run locally
firebase emulators:start

# In another terminal
cd app && npm run dev
```

### 📝 License

MIT License - Feel free to use, modify, and distribute.

---

## 🇫🇷 Français

### Qu'est-ce que Tricountz ?

**Tricountz** est une application web gratuite et open-source qui enrichit votre expérience [Tricount](https://www.tricount.com/) avec des fonctionnalités avancées que l'application officielle ne propose pas. Entrez simplement votre code Tricount et débloquez des analyses approfondies de vos dépenses partagées.

🌐 **Utilisez-le gratuitement :** [https://tricountz.web.app](https://tricountz.web.app)

### ✨ Fonctionnalités

#### 📈 Graphique d'évolution des soldes
Suivez l'évolution du solde de chaque participant au fil du temps avec un graphique interactif. Visualisez d'un coup d'œil qui doit de l'argent et depuis quand.

#### 🔍 Répartition détaillée des dépenses
Consultez l'allocation exacte de chaque dépense - pas seulement qui a payé, mais précisément combien chaque personne doit. Idéal pour les dépenses avec des répartitions personnalisées.

#### 👤 Vue par personne
Sélectionnez n'importe quel participant pour voir :
- Toutes les dépenses le concernant
- Son solde cumulé après chaque dépense
- Total payé vs. part totale
- Impact de chaque dépense sur son solde (+/-)

#### 📜 Historique d'audit
Suivez tous les changements de votre Tricount au fil du temps :
- Dépenses ajoutées, modifiées ou supprimées
- Participants ajoutés ou supprimés
- Modifications de répartition
- Synchronisation automatique quotidienne

#### 🔎 Recherche et filtres
- Recherche de dépenses par description
- Filtre par payeur
- Tri par date ou montant

#### 📥 Export Excel
Exportez toutes vos dépenses vers Excel en un clic. Le fichier inclut les dates, descriptions, montants, payeurs et la part de chaque participant - idéal pour garder une trace ou faire des analyses complémentaires.

#### 📊 Tableau de bord statistiques
- Total des dépenses
- Moyenne par personne
- Plus gros contributeur
- Répartition des paiements avec barres de progression

#### 🌙 Mode sombre
Support complet du mode sombre avec détection des préférences système.

### 🔒 Confidentialité et stockage des données

- **Votre liste de Tricounts reste privée** : La liste des Tricounts que vous avez ajoutés est stockée localement dans votre navigateur - vous seul savez quels Tricounts vous suivez
- **Pourquoi nous stockons les données d'audit** : Tricount ne propose aucun historique des modifications - impossible de savoir qui a modifié ou supprimé une dépense, ce qui nous semble être une fonctionnalité essentielle pour des finances partagées. Pour combler ce manque, vos données Tricount sont synchronisées quotidiennement en arrière-plan sur nos serveurs. Cela nous permet de détecter et d'enregistrer chaque changement (nouvelles dépenses, modifications, suppressions) même lorsque vous n'utilisez pas l'application. Sans ce stockage côté serveur, nous ne pourrions pas suivre les changements qui se produisent entre vos visites
- **Les données d'audit sont stockées de manière sécurisée** : Ces données ne sont accessibles que si vous connaissez le code Tricount (même modèle de sécurité que Tricount lui-même)
- **Aucun compte requis** : Entrez simplement votre code Tricount
- **Open source** : Vous pouvez auditer le code vous-même et vérifier exactement quelles données sont collectées
- **Suppression des données** : Vous pouvez supprimer toutes vos données à tout moment directement depuis l'application (cliquez sur la corbeille → "Supprimer l'historique"). Pas besoin de contacter qui que ce soit - vous gardez le contrôle total

### 🛠️ Stack technique

- **Frontend** : Vue.js 3, TypeScript, Tailwind CSS, Chart.js
- **Backend** : Firebase Cloud Functions (Node.js)
- **Base de données** : Firebase Firestore (uniquement pour l'historique d'audit)
- **Hébergement** : Firebase Hosting

### 🚀 Auto-hébergement

Vous voulez héberger votre propre instance ? Clonez le repo et :

```bash
# Installer les dépendances
cd app && npm install
cd ../functions && npm install

# Lancer en local
firebase emulators:start

# Dans un autre terminal
cd app && npm run dev
```

### 📝 Licence

Licence MIT - Libre d'utilisation, modification et distribution.

---

## 🤝 Contributing / Contribuer

Contributions are welcome! Feel free to open issues or pull requests.

Les contributions sont les bienvenues ! N'hésitez pas à ouvrir des issues ou des pull requests.

---

Made with ❤️ for the Tricount community

