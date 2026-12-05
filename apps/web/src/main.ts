// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Punkt wejścia klienta webowego Danaco Too.
import './styles/too.css';
import './styles/kit.css';
import './styles/application.css';
import './styles/text.css';
import { TooApp } from './ui/app.ts';
import { registerComponents } from './ui/html.ts';
import { applyAppearance } from './ui/theme.ts';

applyAppearance();
registerComponents();
const root = document.getElementById('aplikacja');
if (!root) throw new Error('Brak elementu #aplikacja');
const app = new TooApp();
void app.start(root);
