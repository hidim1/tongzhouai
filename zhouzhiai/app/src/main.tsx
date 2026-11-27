import {AdminComputerControl} from './AdminComputerControl';
import React,{lazy} from 'react';
import { createRoot } from 'react-dom/client';
import { Preview } from './Preview';
const PreviewSettings=lazy(()=>import('./PreviewSettings').then(m=>({default:m.PreviewSettings})));
const AdminMembers=lazy(()=>import('./AdminMembers').then(m=>({default:m.AdminMembers})));
import './styles.css';
import '../server/ui/scrollbars.css';
createRoot(document.getElementById('root')!).render(<React.StrictMode><Preview ComputerView={AdminComputerControl} SettingsView={PreviewSettings} MembersView={AdminMembers}/></React.StrictMode>);
