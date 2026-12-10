// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/web/src/main.ts
// Responsibility:   Implements main.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
// Punkt wejścia klienta webowego Danaco Too.
import './styles/too.css';
import './styles/kit.css';
import './styles/application.css';
import './styles/text.css';
import { TooApp } from './ui/app.ts';
import { registerComponents } from './ui/html.ts';
import { applyAppearance, migrateLegacyPreferences } from './ui/theme.ts';

migrateLegacyPreferences();
applyAppearance();
registerComponents();
const root = document.getElementById('app');
if (!root) throw new Error('Brak elementu #aplikacja');
const app = new TooApp();
void app.start(root);

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
