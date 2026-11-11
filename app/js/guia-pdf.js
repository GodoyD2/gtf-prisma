// Guia de Ações: as páginas do documento (A4 paisagem), como HTML.
//
// Sem DOM e sem estado: recebe as linhas da edição e devolve as folhas. A aba
// PDF da tela mostra essas folhas, e "Gerar PDF" imprime as mesmas (a cópia vai
// para o body por app/js/impressao.js). Capa, tabelas sem partir setor pequeno,
// glossário e disclaimer. Rascunho sai com marca d'água; edição publicada, sem.

import {
  REC, ok, T, n0, n1, n2, dataBR, fPreco, fPct, valorDe, temProprio, alvoDe, potencialDe, contagens, agrupar,
  letraDaFonte, rotuloDeFonte,
} from './guia-regras.js';

/* MARCA. Nome e assinatura num lugar só: num rebranding, muda aqui e no bloco de marca do guia.css. */
export const MARCA = {
  produto: 'The Link',
  selo: 'Research',
  casa: 'The Link · GTF Capital',
  // Logo "prisma" horizontal, só paths (sai vetorial na impressão). Sem transform/filter/mask.
  logoNegativo: `<path fill="#0B667D" d="M7.39 89.66C5.47 88.02 4 82.08 4 79.28C4 73.74 6.37 71.74 11.04 69.6C14.49 68.03 19.98 67.95 23.74 67.83C29.86 67.64 35.51 67.52 41.65 67.52C53.94 67.52 66.03 67.81 78.29 67.96L83.38 68.02L157.75 213.98L154.85 215.53L7.39 89.66Z"/><path fill="#1A9CD6" d="M161.33 216.42C160.46 216.85 159.44 217.15 158.66 217.15C157.48 217.15 155.05 216.41 154.62 215.58L54.59 21.91C53.98 20.74 53.82 17.17 53.82 15.79C53.82 8.04 57.69 4 65.46 4C69.19 4 72.79 4.82 76.35 5.86C90.29 9.91 104.83 14.14 118.52 18.86C119.58 19.22 120.64 19.58 121.71 19.94Z"/><path fill="#7FD0F4" d="M120.22 19.44C131.58 23.29 143.59 26.83 154.8 30.89C159.27 32.5 163.59 34.13 163.59 39.37C163.59 58.53 163.32 77.78 163.29 96.97L163.1 214.66C163.1 215.5 161.53 216.49 160.04 216.93Z"/><path fill="#FFFFFF" d="M193.6 25.83H275.32V39.37H242.15V125.83H226.78V39.37H193.6ZM285.41 25.83H300.48V67.53H352.06V25.83H367.13V125.83H352.06V81.34H300.48V125.83H285.41ZM384.53 25.83H456V39.37H399.6V67.53H450.64V80.78H399.6V112.29H455.55V125.83H384.53ZM468.6 25.83H474.68V120.31H527V125.83H468.6ZM539.18 25.83H545.26V125.83H539.18ZM563.49 25.83H570.99L620.49 97.65L633.53 117.7V25.83H639.61V125.83H632.17L582.57 53.86L569.44 33.59V125.83H563.49ZM657.82 25.83H663.9V85.08L726.25 25.83H734.3L689.84 67.98L735.12 125.83H727.64L685.45 71.93L663.9 92.32V125.83H657.82Z"/><path fill="#7FD0F4" d="M193.6 150.83H218.76C227.71 150.83 235.22 157.58 236.18 166.48C237.14 175.38 231.24 183.58 222.49 185.49L239.19 212.63H232.14L215.69 185.89H199.68V212.63H193.6ZM199.68 156.32V180.3H218.76C225.08 180.3 230.2 174.93 230.2 168.31C230.2 161.69 225.08 156.32 218.76 156.32ZM264.96 150.83H305.65V156.32H271.04V178.01H302.6V183.38H271.04V207.15H305.39V212.63H264.96ZM363.84 156.08C360.15 151.99 354.67 150.09 349.24 150.09C344.23 150.09 339.12 151.48 335.11 154.55C331.3 157.47 328.83 161.69 328.83 166.55C328.78 177.15 340.11 180.55 348.3 183.34C351.88 184.56 356.47 186.1 359.58 188.24C362.23 190.07 363.8 192.23 363.83 195.53C363.83 198.97 362.17 201.94 359.58 204.13C356.4 206.82 352.18 208.05 348.06 208.05C343.33 208.05 338.62 206.13 335.66 202.36L331.21 205.86C335.22 210.97 341.69 213.37 348.06 213.38C353.42 213.37 358.87 211.84 363.12 208.49C367.17 205.31 369.74 200.75 369.74 195.53C369.79 184.36 359.06 180.53 350.27 177.53C346.74 176.33 342.02 174.82 338.88 172.86C336.46 171.35 334.77 169.54 334.74 166.55C334.74 163.5 336.27 160.88 338.59 158.96C341.54 156.52 345.46 155.42 349.24 155.42C353.16 155.42 356.99 156.94 359.64 159.87ZM395.2 150.83H435.89V156.32H401.28V178.01H432.84V183.38H401.28V207.15H435.63V212.63H395.2ZM482.6 150.83H490.08L514.44 212.63H507.84L502.13 198.14H470.55L464.84 212.63H458.25ZM486.34 158.08L472.67 192.77H500.01ZM539.4 150.83H564.55C573.51 150.83 581.02 157.58 581.98 166.48C582.94 175.38 577.04 183.58 568.29 185.49L584.99 212.63H577.94L561.49 185.89H545.48V212.63H539.4ZM545.48 156.32V180.3H564.55C570.88 180.3 576 174.93 576 168.31C576 161.69 570.88 156.32 564.55 156.32ZM662.94 160.67C654.2 150.87 640.32 147.49 628.06 152.17C615.79 156.85 607.69 168.61 607.69 181.73C607.69 194.86 615.79 206.62 628.06 211.3C640.32 215.98 654.2 212.6 662.94 202.8L658.54 198.88C651.59 207.13 640.38 210.06 630.43 206.24C620.49 202.42 613.89 192.65 613.89 181.73C613.89 170.82 620.49 161.05 630.43 157.23C640.38 153.41 651.59 156.34 658.54 164.59ZM686.96 150.83H693.04V178.07H729.04V150.83H735.12V212.63H729.04V183.67H693.04V212.63H686.96Z"/>`,
  logoCor: `<path fill="#0B667D" d="M7.39 89.66C5.47 88.02 4 82.08 4 79.28C4 73.74 6.37 71.74 11.04 69.6C14.49 68.03 19.98 67.95 23.74 67.83C29.86 67.64 35.51 67.52 41.65 67.52C53.94 67.52 66.03 67.81 78.29 67.96L83.38 68.02L157.75 213.98L154.85 215.53L7.39 89.66Z"/><path fill="#1A9CD6" d="M161.33 216.42C160.46 216.85 159.44 217.15 158.66 217.15C157.48 217.15 155.05 216.41 154.62 215.58L54.59 21.91C53.98 20.74 53.82 17.17 53.82 15.79C53.82 8.04 57.69 4 65.46 4C69.19 4 72.79 4.82 76.35 5.86C90.29 9.91 104.83 14.14 118.52 18.86C119.58 19.22 120.64 19.58 121.71 19.94Z"/><path fill="#7FD0F4" d="M120.22 19.44C131.58 23.29 143.59 26.83 154.8 30.89C159.27 32.5 163.59 34.13 163.59 39.37C163.59 58.53 163.32 77.78 163.29 96.97L163.1 214.66C163.1 215.5 161.53 216.49 160.04 216.93Z"/><path fill="#1D1D1B" d="M193.6 25.83H275.32V39.37H242.15V125.83H226.78V39.37H193.6ZM285.41 25.83H300.48V67.53H352.06V25.83H367.13V125.83H352.06V81.34H300.48V125.83H285.41ZM384.53 25.83H456V39.37H399.6V67.53H450.64V80.78H399.6V112.29H455.55V125.83H384.53ZM468.6 25.83H474.68V120.31H527V125.83H468.6ZM539.18 25.83H545.26V125.83H539.18ZM563.49 25.83H570.99L620.49 97.65L633.53 117.7V25.83H639.61V125.83H632.17L582.57 53.86L569.44 33.59V125.83H563.49ZM657.82 25.83H663.9V85.08L726.25 25.83H734.3L689.84 67.98L735.12 125.83H727.64L685.45 71.93L663.9 92.32V125.83H657.82Z"/><path fill="#0B667D" d="M193.6 150.83H218.76C227.71 150.83 235.22 157.58 236.18 166.48C237.14 175.38 231.24 183.58 222.49 185.49L239.19 212.63H232.14L215.69 185.89H199.68V212.63H193.6ZM199.68 156.32V180.3H218.76C225.08 180.3 230.2 174.93 230.2 168.31C230.2 161.69 225.08 156.32 218.76 156.32ZM264.96 150.83H305.65V156.32H271.04V178.01H302.6V183.38H271.04V207.15H305.39V212.63H264.96ZM363.84 156.08C360.15 151.99 354.67 150.09 349.24 150.09C344.23 150.09 339.12 151.48 335.11 154.55C331.3 157.47 328.83 161.69 328.83 166.55C328.78 177.15 340.11 180.55 348.3 183.34C351.88 184.56 356.47 186.1 359.58 188.24C362.23 190.07 363.8 192.23 363.83 195.53C363.83 198.97 362.17 201.94 359.58 204.13C356.4 206.82 352.18 208.05 348.06 208.05C343.33 208.05 338.62 206.13 335.66 202.36L331.21 205.86C335.22 210.97 341.69 213.37 348.06 213.38C353.42 213.37 358.87 211.84 363.12 208.49C367.17 205.31 369.74 200.75 369.74 195.53C369.79 184.36 359.06 180.53 350.27 177.53C346.74 176.33 342.02 174.82 338.88 172.86C336.46 171.35 334.77 169.54 334.74 166.55C334.74 163.5 336.27 160.88 338.59 158.96C341.54 156.52 345.46 155.42 349.24 155.42C353.16 155.42 356.99 156.94 359.64 159.87ZM395.2 150.83H435.89V156.32H401.28V178.01H432.84V183.38H401.28V207.15H435.63V212.63H395.2ZM482.6 150.83H490.08L514.44 212.63H507.84L502.13 198.14H470.55L464.84 212.63H458.25ZM486.34 158.08L472.67 192.77H500.01ZM539.4 150.83H564.55C573.51 150.83 581.02 157.58 581.98 166.48C582.94 175.38 577.04 183.58 568.29 185.49L584.99 212.63H577.94L561.49 185.89H545.48V212.63H539.4ZM545.48 156.32V180.3H564.55C570.88 180.3 576 174.93 576 168.31C576 161.69 570.88 156.32 564.55 156.32ZM662.94 160.67C654.2 150.87 640.32 147.49 628.06 152.17C615.79 156.85 607.69 168.61 607.69 181.73C607.69 194.86 615.79 206.62 628.06 211.3C640.32 215.98 654.2 212.6 662.94 202.8L658.54 198.88C651.59 207.13 640.38 210.06 630.43 206.24C620.49 202.42 613.89 192.65 613.89 181.73C613.89 170.82 620.49 161.05 630.43 157.23C640.38 153.41 651.59 156.34 658.54 164.59ZM686.96 150.83H693.04V178.07H729.04V150.83H735.12V212.63H729.04V183.67H693.04V212.63H686.96Z"/>`,
  // Outras assinaturas do mesmo jogo (The-Link-Research-logo/svg/prisma), também só paths.
  faixaCor: `<path fill="#0B667D" d="M5.86 51.04C4.81 50.14 4 46.89 4 45.35C4 42.3 5.3 41.21 7.87 40.03C9.76 39.17 12.78 39.12 14.84 39.06C18.2 38.95 21.31 38.89 24.68 38.89C31.43 38.89 38.07 39.05 44.8 39.13L47.59 39.16L88.44 119.33L86.85 120.18L5.86 51.04Z"/><path fill="#1A9CD6" d="M90.41 120.67C89.93 120.9 89.37 121.07 88.94 121.07C88.29 121.07 86.96 120.66 86.73 120.2L31.79 13.84C31.45 13.19 31.36 11.23 31.36 10.48C31.36 6.22 33.49 4 37.76 4C39.8 4 41.78 4.45 43.73 5.02C51.39 7.25 59.38 9.57 66.9 12.16C67.48 12.36 68.06 12.56 68.65 12.75Z"/><path fill="#7FD0F4" d="M67.83 12.48C74.07 14.6 80.67 16.54 86.83 18.77C89.28 19.65 91.65 20.55 91.65 23.43C91.65 33.95 91.51 44.52 91.49 55.06L91.38 119.7C91.38 120.16 90.52 120.7 89.7 120.94Z"/><path fill="#1D1D1B" d="M113.78 18.77H195.5V32.31H162.32V118.77H146.95V32.31H113.78ZM205.59 18.77H220.66V60.46H272.24V18.77H287.31V118.77H272.24V74.28H220.66V118.77H205.59ZM304.71 18.77H376.18V32.31H319.78V60.47H370.82V73.71H319.78V105.23H375.73V118.77H304.71ZM388.78 18.77H394.86V113.25H447.18V118.77H388.78ZM459.36 18.77H465.44V118.77H459.36ZM483.67 18.77H491.16L540.66 90.59L553.71 110.64V18.77H559.79V118.77H552.35L502.75 46.8L489.62 26.53V118.77H483.67ZM578 18.77H584.08V78.02L646.43 18.77H654.48L610.01 60.92L655.3 118.77H647.82L605.62 64.87L584.08 85.26V118.77H578Z"/><path fill="#0B667D" d="M689.3 4H692.5V121.07H689.3Z"/><path fill="#0B667D" d="M726.5 18.77H764.29C778.64 18.77 790.58 29.8 791.71 44.11C792.85 58.41 782.79 71.18 768.62 73.44L796.5 118.77H789.36L761.69 73.79H732.58V118.77H726.5ZM732.58 24.29V68.15H764.29C776.12 68.15 785.72 58.34 785.72 46.22C785.72 34.11 776.12 24.29 764.29 24.29ZM807.74 18.77H869.54V24.29H813.82V64.39H864.91V69.79H813.82V113.25H869.16V118.77H807.74ZM929.49 27.61C923.93 20.9 915.42 17.57 906.82 17.57C899.06 17.57 891.24 19.87 885.16 24.8C879.47 29.43 875.91 35.98 875.91 43.4C875.92 73.02 931.77 65.21 931.87 91.84C931.87 98.08 929.02 103.61 924.35 107.66C919.03 112.27 912 114.45 905.03 114.45C896.71 114.45 888.57 110.87 883.67 104.02L878.95 107.39C884.92 115.75 894.92 119.97 905.03 119.97C913.33 119.97 921.65 117.42 928.08 112.04C934.15 106.95 937.86 99.83 937.86 91.84C937.84 59.82 882 67.07 881.9 43.4C881.9 37.76 884.57 32.83 888.83 29.24C893.81 25.04 900.37 23.09 906.82 23.09C913.78 23.09 920.54 25.9 925.02 31.31ZM948.57 18.77H1010.37V24.29H954.65V64.39H1005.74V69.79H954.65V113.25H1009.98V118.77H948.57ZM1055.61 18.77H1063.09L1103.35 118.77H1096.6L1086.49 93.67H1032.2L1022.1 118.77H1015.35ZM1059.35 26.25L1034.38 88.27H1084.31ZM1113.28 18.77H1151.07C1165.42 18.77 1177.36 29.8 1178.49 44.11C1179.62 58.41 1169.57 71.18 1155.4 73.44L1183.28 118.77H1176.14L1148.47 73.79H1119.36V118.77H1113.28ZM1119.36 24.29V68.15H1151.07C1162.9 68.15 1172.5 58.34 1172.5 46.22C1172.5 34.11 1162.9 24.29 1151.07 24.29ZM1278.21 33.85C1263.86 18.47 1241.57 13.42 1222 21.13C1202.43 28.84 1189.56 47.74 1189.56 68.77C1189.56 89.8 1202.43 108.7 1222 116.41C1241.57 124.12 1263.86 119.07 1278.21 103.69L1273.9 99.67C1261.35 113.54 1241.71 118.17 1224.43 111.33C1207.15 104.5 1195.76 87.6 1195.76 68.77C1195.76 49.94 1207.15 33.04 1224.43 26.21C1241.71 19.37 1261.35 24 1273.9 37.87ZM1286.48 18.77H1292.56V64.55H1355.6V18.77H1361.68V118.77H1355.6V70.19H1292.56V118.77H1286.48Z"/>`,
  faixaNegativo: `<path fill="#0B667D" d="M5.86 51.04C4.81 50.14 4 46.89 4 45.35C4 42.3 5.3 41.21 7.87 40.03C9.76 39.17 12.78 39.12 14.84 39.06C18.2 38.95 21.31 38.89 24.68 38.89C31.43 38.89 38.07 39.05 44.8 39.13L47.59 39.16L88.44 119.33L86.85 120.18L5.86 51.04Z"/><path fill="#1A9CD6" d="M90.41 120.67C89.93 120.9 89.37 121.07 88.94 121.07C88.29 121.07 86.96 120.66 86.73 120.2L31.79 13.84C31.45 13.19 31.36 11.23 31.36 10.48C31.36 6.22 33.49 4 37.76 4C39.8 4 41.78 4.45 43.73 5.02C51.39 7.25 59.38 9.57 66.9 12.16C67.48 12.36 68.06 12.56 68.65 12.75Z"/><path fill="#7FD0F4" d="M67.83 12.48C74.07 14.6 80.67 16.54 86.83 18.77C89.28 19.65 91.65 20.55 91.65 23.43C91.65 33.95 91.51 44.52 91.49 55.06L91.38 119.7C91.38 120.16 90.52 120.7 89.7 120.94Z"/><path fill="#FFFFFF" d="M113.78 18.77H195.5V32.31H162.32V118.77H146.95V32.31H113.78ZM205.59 18.77H220.66V60.46H272.24V18.77H287.31V118.77H272.24V74.28H220.66V118.77H205.59ZM304.71 18.77H376.18V32.31H319.78V60.47H370.82V73.71H319.78V105.23H375.73V118.77H304.71ZM388.78 18.77H394.86V113.25H447.18V118.77H388.78ZM459.36 18.77H465.44V118.77H459.36ZM483.67 18.77H491.16L540.66 90.59L553.71 110.64V18.77H559.79V118.77H552.35L502.75 46.8L489.62 26.53V118.77H483.67ZM578 18.77H584.08V78.02L646.43 18.77H654.48L610.01 60.92L655.3 118.77H647.82L605.62 64.87L584.08 85.26V118.77H578Z"/><path fill="#7FD0F4" d="M689.3 4H692.5V121.07H689.3Z"/><path fill="#7FD0F4" d="M726.5 18.77H764.29C778.64 18.77 790.58 29.8 791.71 44.11C792.85 58.41 782.79 71.18 768.62 73.44L796.5 118.77H789.36L761.69 73.79H732.58V118.77H726.5ZM732.58 24.29V68.15H764.29C776.12 68.15 785.72 58.34 785.72 46.22C785.72 34.11 776.12 24.29 764.29 24.29ZM807.74 18.77H869.54V24.29H813.82V64.39H864.91V69.79H813.82V113.25H869.16V118.77H807.74ZM929.49 27.61C923.93 20.9 915.42 17.57 906.82 17.57C899.06 17.57 891.24 19.87 885.16 24.8C879.47 29.43 875.91 35.98 875.91 43.4C875.92 73.02 931.77 65.21 931.87 91.84C931.87 98.08 929.02 103.61 924.35 107.66C919.03 112.27 912 114.45 905.03 114.45C896.71 114.45 888.57 110.87 883.67 104.02L878.95 107.39C884.92 115.75 894.92 119.97 905.03 119.97C913.33 119.97 921.65 117.42 928.08 112.04C934.15 106.95 937.86 99.83 937.86 91.84C937.84 59.82 882 67.07 881.9 43.4C881.9 37.76 884.57 32.83 888.83 29.24C893.81 25.04 900.37 23.09 906.82 23.09C913.78 23.09 920.54 25.9 925.02 31.31ZM948.57 18.77H1010.37V24.29H954.65V64.39H1005.74V69.79H954.65V113.25H1009.98V118.77H948.57ZM1055.61 18.77H1063.09L1103.35 118.77H1096.6L1086.49 93.67H1032.2L1022.1 118.77H1015.35ZM1059.35 26.25L1034.38 88.27H1084.31ZM1113.28 18.77H1151.07C1165.42 18.77 1177.36 29.8 1178.49 44.11C1179.62 58.41 1169.57 71.18 1155.4 73.44L1183.28 118.77H1176.14L1148.47 73.79H1119.36V118.77H1113.28ZM1119.36 24.29V68.15H1151.07C1162.9 68.15 1172.5 58.34 1172.5 46.22C1172.5 34.11 1162.9 24.29 1151.07 24.29ZM1278.21 33.85C1263.86 18.47 1241.57 13.42 1222 21.13C1202.43 28.84 1189.56 47.74 1189.56 68.77C1189.56 89.8 1202.43 108.7 1222 116.41C1241.57 124.12 1263.86 119.07 1278.21 103.69L1273.9 99.67C1261.35 113.54 1241.71 118.17 1224.43 111.33C1207.15 104.5 1195.76 87.6 1195.76 68.77C1195.76 49.94 1207.15 33.04 1224.43 26.21C1241.71 19.37 1261.35 24 1273.9 37.87ZM1286.48 18.77H1292.56V64.55H1355.6V18.77H1361.68V118.77H1355.6V70.19H1292.56V118.77H1286.48Z"/>`,
  empilhadoCor: `<path fill="#0B667D" d="M9.25 136.87C6.28 134.32 4 125.12 4 120.78C4 112.17 7.67 109.08 14.92 105.76C20.27 103.32 28.79 103.19 34.62 103.01C44.11 102.72 52.88 102.54 62.4 102.54C81.46 102.54 100.22 102.98 119.24 103.21L127.12 103.31L242.49 329.71L237.99 332.12L9.25 136.87Z"/><path fill="#1A9CD6" d="M248.04 333.49C246.69 334.17 245.11 334.64 243.9 334.64C242.07 334.64 238.3 333.47 237.64 332.19L82.47 31.79C81.53 29.96 81.28 24.42 81.28 22.29C81.28 10.27 87.29 4 99.34 4C105.11 4 110.7 5.28 116.22 6.88C137.85 13.17 160.4 19.72 181.64 27.05C183.28 27.61 184.93 28.17 186.58 28.73Z"/><path fill="#7FD0F4" d="M184.27 27.95C201.89 33.93 220.53 39.41 237.92 45.7C244.85 48.21 251.55 50.74 251.55 58.87C251.55 88.58 251.14 118.45 251.09 148.21L250.79 330.77C250.79 332.07 248.35 333.6 246.04 334.28Z"/><path fill="#1D1D1B" d="M291.25 47.04H372.97V60.58H339.79V147.04H324.42V60.58H291.25ZM383.06 47.04H398.13V88.73H449.71V47.04H464.78V147.04H449.71V102.54H398.13V147.04H383.06ZM482.18 47.04H553.65V60.58H497.25V88.74H548.28V101.98H497.25V133.5H553.19V147.04H482.18ZM328.08 169H334.16V263.48H386.48V269H328.08ZM398.66 169H404.74V269H398.66ZM422.97 169H430.46L479.96 240.82L493.01 260.87V169H499.09V269H491.64L442.04 197.03L428.91 176.76V269H422.97ZM517.3 169H523.38V228.25L585.73 169H593.78L549.31 211.15L594.6 269H587.11L544.92 215.1L523.38 235.49V269H517.3Z"/><path fill="#0B667D" d="M291.25 291H308.52C314.12 291 318.87 295.09 319.71 300.62C320.54 306.16 317.2 311.47 311.85 313.12L321.62 329H314.72L305.26 313.62H297.33V329H291.25ZM297.33 296.46V308.05H308.52C311.41 308.05 313.75 305.45 313.75 302.25C313.75 299.05 311.41 296.46 308.52 296.46ZM330.79 291H358.33V296.46H336.87V306.69H356.26V312.03H336.87V323.54H358.15V329H330.79ZM389.61 293.92C387.11 291.51 383.55 290.54 380.14 290.54C376.87 290.54 373.47 291.34 370.75 293.22C368.09 295.05 366.27 297.83 366.27 301.12C366.22 304.66 368.14 307.23 371.07 308.99C373.49 310.46 376.56 311.37 379.26 312.2C381.36 312.84 384.23 313.69 386.09 314.83C387.37 315.62 388.23 316.5 388.29 318.06C388.29 319.74 387.39 321.15 386.12 322.19C384.26 323.73 381.73 324.41 379.34 324.41C376.75 324.41 374.15 323.43 372.38 321.5L368.35 325.17C371.12 328.2 375.34 329.45 379.34 329.45C382.85 329.45 386.48 328.57 389.37 326.53C392.18 324.54 394.07 321.57 394.07 318.06C394.13 314.43 392.35 311.68 389.39 309.71C386.95 308.1 383.87 307.11 381.08 306.26C378.99 305.62 376.03 304.79 374.14 303.74C373.07 303.14 372.11 302.43 372.06 301.12C372.06 299.68 372.86 298.47 373.95 297.58C375.65 296.19 377.98 295.58 380.14 295.58C382.26 295.58 384.29 296.37 385.82 297.85ZM403.07 291H430.61V296.46H409.15V306.69H428.54V312.03H409.15V323.54H430.43V329H403.07ZM452.51 291H459.99L474.44 329H468.1L465.1 321.11H447.4L444.4 329H438.06ZM456.25 297.84L449.44 315.76H463.06ZM483.12 291H500.39C505.99 291 510.75 295.09 511.58 300.62C512.41 306.16 509.07 311.47 503.72 313.12L513.49 329H506.59L497.13 313.62H489.2V329H483.12ZM489.2 296.46V308.05H500.39C503.28 308.05 505.63 305.45 505.63 302.25C505.63 299.05 503.28 296.46 500.39 296.46ZM555.2 297.57C549.97 291.26 541.34 288.91 533.63 291.7C525.92 294.48 520.78 301.8 520.78 310C520.78 318.2 525.92 325.51 533.63 328.3C541.34 331.08 549.97 328.73 555.2 322.42L550.65 318.64C547.16 323.34 541.24 325.17 535.9 323.22C530.56 321.27 526.98 315.96 526.98 310C526.98 304.03 530.56 298.72 535.9 296.77C541.24 294.82 547.16 296.66 550.65 301.35ZM563.29 291H569.37V306.68H588.52V291H594.6V329H588.52V312.25H569.37V329H563.29Z"/>`,
  simbolo: `<path fill="#0B667D" d="M15.47 196.87C11.24 193.25 8 180.17 8 174C8 161.77 13.22 157.37 23.52 152.66C31.12 149.18 43.24 149 51.52 148.75C65.02 148.33 77.48 148.07 91.02 148.07C118.11 148.07 144.77 148.71 171.81 149.03L183.02 149.17L347.02 471L340.62 474.42L15.47 196.87Z"/><path fill="#1A9CD6" d="M354.9 476.38C352.99 477.34 350.74 478 349.02 478C346.42 478 341.06 476.35 340.12 474.52L119.55 47.5C118.21 44.91 117.85 37.03 117.85 34C117.85 16.91 126.39 8 143.52 8C151.73 8 159.68 9.82 167.52 12.1C198.26 21.03 230.32 30.35 260.52 40.76C262.85 41.56 265.19 42.36 267.55 43.15Z"/><path fill="#7FD0F4" d="M264.26 42.04C289.31 50.54 315.79 58.34 340.52 67.28C350.37 70.84 359.9 74.44 359.9 86C359.9 128.23 359.31 170.69 359.24 213L358.81 472.5C358.81 474.35 355.34 476.53 352.07 477.5Z"/>`,
  caixa: { horizontal: '0 0 739.12 221.15', faixa: '0 0 1365.68 125.07', empilhado: '0 0 598.6 338.64', simbolo: '0 0 367.9 486' },
  // Capa do PDF: 'a' feixe (faixa escura no alto, planos em sangria), 'b' editorial (toda clara), 'c' prisma (símbolo gigante à esquerda).
  // Para ver outra sem mexer aqui: /?capa=a#/guia/imprimir (o ?capa= tem de vir antes do #; a forma #/guia/imprimir?capa=a não funciona).
  capa: 'b',
  // Sem capa desde 11/11/2026 (pedido da equipe): o PDF abre direto na tabela. A data de elaboração
  // segue no topo de cada página e no disclaimer. Para voltar, `comCapa: true`.
  comCapa: false,
};
const logoSvg = (cls, paths, caixa = MARCA.caixa.horizontal) => `<svg class="${cls}" viewBox="${caixa}" role="img" aria-label="The Link Research">${paths}</svg>`;

/** Qual capa sai: a pedida em `d.capa`; senão `?capa=` no endereço (antes ou depois do #); senão MARCA.capa. */
function qualCapa(pedida) {
  let c = pedida;
  if (!c && typeof location !== 'undefined') c = (/[?&]capa=([a-c])(?![\w-])/i.exec(`${location.search || ''}&${location.hash || ''}`) || [])[1];
  c = String(c || MARCA.capa).toLowerCase();
  return c === 'b' || c === 'c' ? c : 'a';
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/*
 * O símbolo viaja com as folhas, e cada cópia leva ids próprios.
 *
 * Na impressão o resto do body some (display: none). A aba PDF e a cópia de
 * impressão convivem no documento: com o mesmo id nas duas, `url(#...)` resolve
 * para a primeira, que é a da aba escondida, e degradê dentro de árvore
 * escondida não pinta: o prisma saía só com o filete branco. Por isso o
 * prefixo dos ids é de quem chama (`ids`).
 */
const faces = (p) => `<path d="M17.1 13.6L32 8L32 12.2L17.7 15.1Z" fill="url(#${p}-r1)"/><path d="M18.2 16L32 15.4L32 19.2L18.9 17.6Z" fill="url(#${p}-r2)"/><path d="M19.3 18.4L32 22.6L32 26.6L20.2 19.9Z" fill="url(#${p}-r3)"/><path d="M12.5 6.5L1 26L14 16.8Z" fill="url(#${p}-esq)"/><path d="M1 26L14 16.8L19.5 26Z" fill="url(#${p}-base)"/><path d="M12.5 6.5L24.5 26L19.5 26L14 16.8Z" fill="url(#${p}-dir)"/><path d="M12.5 6.5L14 16.8" stroke="#fff" stroke-opacity=".85" stroke-width=".55" stroke-linecap="round"/>`;
const simbolos = (p) => `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="${p}-feixe" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>
  <linearGradient id="${p}-feixe-c" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5b5cf0" stop-opacity="0"/><stop offset="1" stop-color="#5b5cf0"/></linearGradient>
  <linearGradient id="${p}-r1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3441c8"/><stop offset="1" stop-color="#6f7cff" stop-opacity=".35"/></linearGradient>
  <linearGradient id="${p}-r2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#138a8e"/><stop offset="1" stop-color="#4fd0cf" stop-opacity=".35"/></linearGradient>
  <linearGradient id="${p}-r3" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8b6cf5"/><stop offset="1" stop-color="#c7b6ff" stop-opacity=".35"/></linearGradient>
  <linearGradient id="${p}-esq" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4557dc"/><stop offset="1" stop-color="#232b78"/></linearGradient>
  <linearGradient id="${p}-dir" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8196ff"/><stop offset="1" stop-color="#3143c2"/></linearGradient>
  <linearGradient id="${p}-base" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a1e50"/><stop offset="1" stop-color="#262f82"/></linearGradient>
  <symbol id="${p}-logo" viewBox="0 0 32 32"><path d="M0 15.3L14 16.4L14 17.2L0 18.3Z" fill="url(#${p}-feixe)"/>${faces(p)}</symbol>
  <symbol id="${p}-logo-claro" viewBox="0 0 32 32"><path d="M0 15.3L14 16.4L14 17.2L0 18.3Z" fill="url(#${p}-feixe-c)"/>${faces(p)}</symbol>
</defs></svg>`;

// ---------------------------------------------------------------- paginação

// Sem o LPA e com o bloco de endividamento (11/11/2026): a companhia e o tamanho cederam largura para caber em 1048 px.
const PDF_COLS = '124px 50px 48px 58px 54px 72px 76px 52px 66px 46px 44px 46px 54px 44px 56px 46px 52px 52px';
/** Altura da linha, da faixa de setor e da área útil da folha, em px. */
const ALT_L = 16.5;
const ALT_F = 23;
const CAP = 628;

/**
 * Distribui os setores pelas folhas.
 *
 * Setor pequeno (até 8 companhias) não se parte; e nunca fica faixa órfã no pé
 * da folha nem linha viúva na seguinte (o corte deixa pelo menos 3 de cada lado).
 */
export function paginar(grupos) {
  const pags = [];
  let atual = [];
  let usado = 0;
  const nova = () => { if (atual.length) pags.push(atual); atual = []; usado = 0; };
  for (const g of grupos) {
    let resto = g.linhas.slice();
    let cont = false;
    while (resto.length) {
      const livre = CAP - usado;
      const tudo = ALT_F + resto.length * ALT_L;
      if (tudo <= livre) { atual.push({ g, cont, linhas: resto }); usado += tudo; break; }
      let cabem = Math.floor((livre - ALT_F) / ALT_L);
      if (resto.length - cabem < 3) cabem = resto.length - 3;
      if ((g.linhas.length <= 8 && !cont) || cabem < 3) {
        if (!atual.length) {
          // Folha vazia e ainda não cabe: setor maior que uma folha inteira. Corta no que couber.
          const max = Math.max(3, Math.floor((CAP - ALT_F) / ALT_L));
          if (resto.length <= max) { atual.push({ g, cont, linhas: resto }); usado += ALT_F + resto.length * ALT_L; break; }
          atual.push({ g, cont, linhas: resto.slice(0, max) }); resto = resto.slice(max); cont = true; nova(); continue;
        }
        nova(); continue;
      }
      atual.push({ g, cont, linhas: resto.slice(0, cabem) }); resto = resto.slice(cabem); cont = true; nova();
    }
  }
  nova();
  return pags;
}

// ------------------------------------------------------------------ peças

function topo(d) {
  return `<header class="gui-pg-topo">${logoSvg("gui-logo-topo", MARCA.logoCor)}<div class="gui-tt">Guia de Ações<span>${esc(d.edicao.mes)}</span></div><div class="gui-dt"><b>Relatório elaborado em ${dataBR(d.hoje)}</b>Preços de fechamento de ${dataBR(d.precosDe)}</div></header>`;
}
function pe(d, n, tot, nota) {
  return `<footer class="gui-pg-pe"><span>${nota}</span><span>${MARCA.produto} ${MARCA.selo} · Guia de Ações · ${esc(d.edicao.mes)} · <b>${n}</b> de ${tot}</span></footer>`;
}

function linhaDaTabela(r) {
  const up = potencialDe(r);
  const cor = (v) => (!ok(v) ? ' gui-tr' : v < 0 ? ' gui-ng' : v > 0 ? ' gui-ps' : '');
  const neg = (v) => (!ok(v) ? ' gui-tr' : v < 0 ? ' gui-ng' : '');
  const mi0 = (v) => (ok(v) ? n0.format(v / 1e6) : T);
  const mi1 = (v) => (ok(v) ? n1.format(v / 1e6) : T);
  const d1 = (v) => (ok(v) ? n1.format(v) : T);
  const d2 = (v) => (ok(v) ? n2.format(v) : T);
  const v = (c) => valorDe(r, c);
  const rec = r.rec ? `<i class="gui-pc gui-${REC[r.rec].c}">${REC[r.rec].r}</i>` : '<i class="gui-tr" style="font-style:normal;padding-left:6px">–</i>';
  return `<div class="gui-pl"><span class="gui-nm">${esc(r.nome)}</span><span class="gui-tk">${esc(r.t)}</span><span class="gui-n">${fPreco(r.p)}</span><span class="gui-n">${temProprio(r) ? `<i class="gui-dmd"></i>${letraDaFonte(r) ? `<i class="gui-dml">${letraDaFonte(r)}</i>` : ''}` : ''}${fPreco(alvoDe(r))}</span><span class="gui-n${cor(up)}">${fPct(up)}</span><span>${rec}</span><span class="gui-n">${mi0(v('vm'))}</span><span class="gui-n">${mi1(v('liq'))}</span><span class="gui-n${neg(v('l'))}">${mi0(v('l'))}</span><span class="gui-n${neg(v('roe'))}">${fPct(v('roe'), false)}</span><span class="gui-n${neg(v('pl'))}">${d1(v('pl'))}</span><span class="gui-n${neg(v('pvp'))}">${d2(v('pvp'))}</span><span class="gui-n${neg(v('ev'))}">${d1(v('ev'))}</span><span class="gui-n${ok(v('dy')) ? '' : ' gui-tr'}">${fPct(v('dy'), false)}</span><span class="gui-n${ok(v('dle')) ? '' : ' gui-tr'}">${d1(v('dle'))}</span><span class="gui-n${ok(v('dbp')) ? '' : ' gui-tr'}">${d2(v('dbp'))}</span><span class="gui-n${cor(v('ytd'))}">${fPct(v('ytd'))}</span><span class="gui-n${cor(v('a1'))}">${fPct(v('a1'))}</span></div>`;
}

const GLOSSARIO = [
  ['Código', 'Código de negociação na B3. Final 3 é ação ordinária (ON); final 4, 5 ou 6, preferencial (PN); final 11, unit, um pacote de ações negociado como um papel só.'],
  ['Preço', 'Fechamento do pregão indicado no cabeçalho, sem ajuste por proventos.'],
  ['Potencial', 'Preço-alvo dividido pelo preço, menos um. Depende de projeções, que mudam com o cenário macroeconômico, com o setor e com as premissas de cada companhia.'],
  ['Valor de mercado', 'Quantidade de ações multiplicada pelo preço, somadas as classes. Em milhões de reais.'],
  ['Volume médio', 'Volume financeiro médio por dia nos últimos dois meses. Em milhões de reais.'],
  ['Lucro líquido', 'Lucro dos últimos quatro trimestres publicados na CVM. Em milhões de reais.'],
  ['ROE', 'Retorno sobre o patrimônio: lucro líquido de 12 meses dividido pelo patrimônio líquido.'],
  ['P/L', 'Preço dividido pelo lucro por ação de 12 meses. Não se calcula para empresa com prejuízo.'],
  ['P/VPA', 'Preço dividido pelo valor patrimonial por ação.'],
  ['EV/EBITDA', 'Valor da firma (valor de mercado mais dívida líquida) dividido pelo EBITDA de 12 meses. Não se aplica a bancos e seguradoras.'],
  ['DL/EBITDA', 'Dívida líquida (empréstimos e financiamentos menos caixa e aplicações) dividida pelo EBITDA de 12 meses. Negativa quando há caixa líquido. Não se aplica a bancos e seguradoras.'],
  ['DB/PL', 'Dívida bruta (empréstimos e financiamentos de curto e longo prazo) dividida pelo patrimônio líquido do último balanço. Não se aplica a bancos e seguradoras.'],
  ['Dividend yield (DY)', 'Proventos pagos por ação em 12 meses, divididos pelo preço.'],
  ['Desempenho', 'Variação do preço no ano e em 12 meses, ajustada por desdobramento e grupamento.'],
  ['Traço (–)', 'Indicador que não se aplica à companhia ou que não pôde ser calculado.'],
];

/*
 * O texto é o `disclaimerCompleto` dos relatórios do Prisma (app/js/relatorio.js),
 * copiado para cá e passado para "a equipe de análise": o guia ainda não leva
 * assinatura individual. Redação final a validar com a compliance.
 */
function disclaimer(hoje) {
  const d = dataBR(hoje);
  return [
    ['', `Este documento foi elaborado em ${d} pela equipe de análise unicamente para uso do destinatário original, e tem como objetivo somente informar os investidores, não constituindo oferta de compra ou de venda de nenhum título ou valor mobiliário contido neste relatório. As decisões de investimentos e estratégias financeiras devem ser realizadas pelo próprio leitor. O relatório é elaborado de forma independente, e o conteúdo do mesmo não pode ser copiado, reproduzido ou distribuído, no todo ou em parte, a terceiros, sem prévia e expressa autorização. Todas as informações utilizadas neste documento foram redigidas com base em informações públicas, de fontes consideradas fidedignas. Embora tenham sido tomadas todas as medidas razoáveis para assegurar que as informações aqui contidas não são incertas ou equívocas no momento de sua publicação, a equipe de análise não responde pela veracidade das informações do conteúdo. Em observância aos Artigos 20 e 21 da Resolução CVM nº 20/2021, os analistas responsáveis declaram que:`],
    ['(I)', 'São inteiramente responsáveis pelas informações e afirmações contidas neste relatório de análise;'],
    ['(II)', 'As recomendações contidas neste relatório refletem única e exclusivamente a sua opinião pessoal sobre as companhias analisadas e seus valores mobiliários e foram elaboradas de forma independente e autônoma;'],
    ['(III)', 'As informações, opiniões, estimativas e projeções contidas neste documento referem-se à data presente e estão sujeitas a mudanças, não implicando necessariamente na obrigação de qualquer comunicação no sentido de atualização ou revisão com respeito a tal mudança;'],
    ['(IV)', 'Não possuem qualquer vínculo, interesse financeiro direto ou indireto, ou qualquer outra situação que possa comprometer a sua imparcialidade ou configurar conflito de interesses em relação aos valores mobiliários mencionados neste relatório. Caso haja qualquer alteração relevante neste sentido, a informação será divulgada de maneira clara e com o devido destaque no disclaimer dos relatórios de análise subsequentes.'],
    ['', 'Para mais informações consulte a Resolução CVM nº 20, de 25 de fevereiro de 2021, e também o Código de Conduta da Apimec para o Analista de Valores Mobiliários. Este relatório é destinado exclusivamente ao cliente que o contratou. A sua reprodução ou distribuição não autorizada, sob qualquer forma, no todo ou em parte, implicará em sanções cíveis e criminais cabíveis, incluindo a obrigação de reparação de todas as perdas e danos causados, nos termos da Lei nº 9.610/98 e de outras aplicáveis.'],
    ['', 'Rentabilidade passada não representa garantia de rentabilidade futura. Investimentos em renda variável estão sujeitos a perdas, inclusive superiores ao capital aplicado no caso de operações alavancadas. Antes de investir, leia atentamente as informações do produto, avalie sua adequação ao seu perfil de risco e, se necessário, consulte seu assessor de investimentos.'],
  ].map(([m, t]) => `<div class="gui-par">${m ? `<b>${m}</b> ` : ''}${esc(t)}</div>`).join('');
}

// ------------------------------------------------------------------ folhas

/**
 * @param d { linhas, edicao: { id, mes }, hoje, precosDe, anterior, mudancas, rascunho, ids }
 *   `ids` é o prefixo dos ids do símbolo desta cópia (padrão 'gui'; a cópia de impressão usa outro).
 *   `hoje` é a data de elaboração; `mudancas` vem de guia-regras.mudancas().
 * @returns { paginas: [{ rotulo, html }], total, tabelas }
 */
export function paginasDoGuia(dados) {
  const d = { ids: 'gui', ...dados };
  const grupos = agrupar(d.linhas);
  const c = contagens(d.linhas, d.hoje);
  const m = d.mudancas;
  const tot = d.linhas.length;
  const pags = paginar(grupos);
  const capas = MARCA.comCapa ? 1 : 0;
  const total = pags.length + 2 + capas;
  const agua = d.rascunho ? '<div class="gui-agua">RASCUNHO</div>' : '';

  // capa
  const it = [];
  const nomeRec = (k) => (k ? REC[k].r : 'sem recomendação');
  for (const x of [...m.sobe, ...m.nova]) it.push(['s', '▲', x, `${nomeRec(x.de)} → <b>${nomeRec(x.para)}</b>`]);
  for (const x of m.desce) it.push(['d', '▼', x, `${nomeRec(x.de)} → <b>${nomeRec(x.para)}</b>`]);
  for (const x of m.alvo) it.push(['a', '◆', x, x.para != null ? `alvo de <b>R$ ${fPreco(x.para)}</b>, ${esc(rotuloDeFonte(x.fonte))}` : `alvo volta ao consenso, <b>R$ ${fPreco(x.a)}</b>`]);
  for (const x of m.entra) it.push(['e', '+', x, '<b>entra na cobertura</b>']);
  for (const x of m.sai) it.push(['e', '−', x, '<b>sai da cobertura</b>']);
  const MAXM = qualCapa(d.capa) === 'c' ? 8 : 10; // na capa 'c' o índice divide a coluna com as mudanças
  const mostra = it.slice(0, MAXM);
  const pgDe = {};
  pags.forEach((pg, i) => pg.forEach((b) => { if (!(b.g.nome in pgDe)) pgDe[b.g.nome] = i + 1 + capas; }));
  const semMudanca = m.primeira
    ? 'Primeira edição do guia: não há edição anterior para comparar.'
    : 'Sem mudanças em relação à edição anterior.';
  // As três capas usam os mesmos blocos; o que muda é a composição (MARCA.capa).
  const tipo = qualCapa(d.capa);
  const aguaC = (zona = '') => (d.rascunho ? `<div class="gui-agua${zona && ` gui-agua-${zona}`}">RASCUNHO</div>` : '');
  const prisma = `<svg class="gui-capa-prisma" viewBox="${MARCA.caixa.simbolo}" aria-hidden="true">${MARCA.simbolo}</svg>`;
  const kicker = '<div class="gui-capa-kicker">Guia mensal de cobertura</div>';
  const titulo = `<div class="gui-t1" role="heading" aria-level="1">Guia de Ações</div><div class="gui-capa-mes">${esc(d.edicao.mes)}</div>`;
  const meta = `<div class="gui-capa-meta"><div>Relatório elaborado em<b>${dataBR(d.hoje)}</b></div><div>Preços de fechamento de<b>${dataBR(d.precosDe)}</b></div><div>Cobertura<b>${tot} companhias</b></div></div>`;
  const dist = `<section class="gui-capa-dist"><div class="gui-t3">Distribuição das recomendações</div>
          <div class="gui-cd-barra">${c.COMPRA ? `<i class="gui-d-compra" style="flex:${c.COMPRA}"></i>` : ''}${c.NEUTRO ? `<i class="gui-d-neutro" style="flex:${c.NEUTRO}"></i>` : ''}${c.VENDA ? `<i class="gui-d-venda" style="flex:${c.VENDA}"></i>` : ''}${c.vazio ? `<i class="gui-d-vazio" style="flex:${c.vazio}"></i>` : ''}</div>
          <div class="gui-cd-n"><div><b>${c.COMPRA}</b><span><i class="gui-d-compra"></i>Compra</span></div><div><b>${c.NEUTRO}</b><span><i class="gui-d-neutro"></i>Neutro</span></div><div><b>${c.VENDA}</b><span><i class="gui-d-venda"></i>Venda</span></div>${c.vazio ? `<div class="gui-fraco"><b>${c.vazio}</b><span><i class="gui-d-vazio"></i>Sem recomendação</span></div>` : ''}</div></section>`;
  const mud = `<section class="gui-capa-mud"><div class="gui-t3">Mudanças desde a edição anterior${d.anterior ? `<small>${esc(d.anterior.mes)}</small>` : ''}</div>
          ${mostra.length ? mostra.map(([k, s, x, q]) => `<div class="gui-cm"><span class="gui-s gui-${k}">${s}</span><b>${esc(x.t)}</b><span class="gui-n">${esc(x.nome)}</span><span class="gui-q">${q}</span></div>`).join('') : `<div class="gui-cm" style="display:block;border:0;color:var(--doc-tinta-3)">${semMudanca}</div>`}
          ${it.length > MAXM ? `<div class="gui-cm" style="display:block;border:0;color:var(--doc-tinta-3);padding-top:3px">e mais ${it.length - MAXM} mudanças nesta edição</div>` : ''}</section>`;
  const ind = `<section class="gui-capa-ind"><div class="gui-t3">Setores nesta edição<small>companhias · página</small></div><div class="gui-ci">${grupos.map((g) => `<div><span>${esc(g.nome)}</span><i>${g.linhas.length}</i><b>${pgDe[g.nome]}</b></div>`).join('')}</div></section>`;
  const casa = `<div class="gui-capa-casa"><b>${MARCA.casa}</b>Edição ${esc(d.edicao.id)} · ${tot} companhias em ${grupos.length} setores</div>`;
  const nota = 'Recomendação definida pela equipe de análise, papel a papel. Leia o glossário e o disclaimer nas últimas páginas.';
  const peC = (comCasa) => `<div class="gui-capa-pe"><span>${nota}</span><span>${comCasa ? `<b>${MARCA.casa}</b> · Edição ${esc(d.edicao.id)} · ` : ''}1 de ${total}</span></div>`;
  const CAPAS = {
    // a · feixe: faixa escura no alto, os três planos em sangria convergindo sobre a área clara dos dados.
    a: () => `<div class="gui-pg gui-capa gui-capa-a"><div class="gui-ca-fundo"></div>${prisma}
    <div class="gui-ca-hero">${aguaC('escura')}
      ${logoSvg('gui-logo-capa', MARCA.faixaNegativo, MARCA.caixa.faixa)}
      ${kicker}${titulo}${meta}</div>
    <div class="gui-ca-dados">${aguaC()}
      <div class="gui-ca-grade">${dist}${mud}${ind}</div>
      ${peC(true)}</div></div>`,
    // b · editorial: toda clara, assinatura empilhada, fita dos três planos no alto e o índice como sumário à direita.
    b: () => `<div class="gui-pg gui-capa gui-capa-b">${aguaC()}<svg class="gui-cb-fita" viewBox="0 0 297 4" preserveAspectRatio="none" aria-hidden="true"><path fill="#0B667D" d="M0 0H96L98.1 4H0Z"/><path fill="#1A9CD6" d="M96 0H203L205.1 4H98.1Z"/><path fill="#7FD0F4" d="M203 0H297V4H205.1Z"/></svg>
    <div class="gui-cb-corpo">
      ${logoSvg('gui-logo-capa', MARCA.empilhadoCor, MARCA.caixa.empilhado)}
      ${titulo}${meta}
      <div class="gui-capa-grade">${dist}${mud}</div>
      ${peC(false)}</div>
    <aside class="gui-cb-lado">${ind}${casa}</aside></div>`,
    // c · prisma: o símbolo gigante em sangria à esquerda (a aresta vertical dele faz a divisão) e a assinatura em faixa no alto.
    c: () => `<div class="gui-pg gui-capa gui-capa-c">${prisma}${casa}
    <div class="gui-capa-corpo">${aguaC()}
      ${logoSvg('gui-logo-capa', MARCA.faixaCor, MARCA.caixa.faixa)}
      ${titulo}${meta}
      <div class="gui-capa-grade">${dist}${mud}</div>
      ${ind}
      ${peC(false)}</div></div>`,
  };
  const capa = capas ? CAPAS[tipo]() : '';

  // tabela
  const faixasDeColunas = [[2, ''], [3, 'Preço e alvo, em R$'], [1, ''], [2, 'Tamanho, em R$ milhões'], [2, 'Resultado de 12 meses'], [4, 'Múltiplos'], [2, 'Endividamento'], [2, 'Desempenho']];
  const cabT = `<div class="gui-pt-g" style="--pc:${PDF_COLS}">${faixasDeColunas.map(([n, t]) => `<span style="grid-column:span ${n}"${t ? '' : ' class="gui-v"'}>${t}</span>`).join('')}</div>
    <div class="gui-pt-c" style="--pc:${PDF_COLS}"><span>Companhia</span><span>Código</span><span class="gui-n">Preço</span><span class="gui-n">Preço-alvo</span><span class="gui-n">Potencial</span><span>Recomendação</span><span class="gui-n">Valor de mercado</span><span class="gui-n">Vol. médio</span><span class="gui-n">Lucro líquido</span><span class="gui-n">ROE</span><span class="gui-n">P/L</span><span class="gui-n">P/VPA</span><span class="gui-n">EV/EBITDA</span><span class="gui-n">DY</span><span class="gui-n">DL/EBITDA</span><span class="gui-n">DB/PL</span><span class="gui-n">No ano</span><span class="gui-n">12 meses</span></div>`;
  const notaT = '<i class="gui-dmd"></i>alvo escolhido pela equipe (a letra diz a origem, ver glossário); os demais, mediana do consenso das casas. Indicadores de 12 meses a partir das demonstrações na CVM. DY com proventos de 12 meses. Volume médio de 2 meses.';
  const tabs = pags.map((pg, i) => `<div class="gui-pg gui-pg-int">${agua}${topo(d)}${cabT}<div class="gui-pg-corpo" style="--pc:${PDF_COLS}">${pg.map((b) => `<div class="gui-pf">${esc(b.g.nome)}${b.cont ? '<small>continuação</small>' : ''}<em>${b.g.linhas.length} ${b.g.linhas.length === 1 ? 'companhia' : 'companhias'}</em></div>${b.linhas.map(linhaDaTabela).join('')}`).join('')}</div>${pe(d, i + 1 + capas, total, notaT)}</div>`);

  // glossário
  const gloss = `<div class="gui-pg gui-pg-int">${agua}${topo(d)}<div class="gui-pg-h2" role="heading" aria-level="2">Glossário e metodologia<small>Como ler cada coluna da tabela e de onde vem cada número.</small></div>
    <div class="gui-gl-grade"><div class="gui-gl-cx">
      <div class="gui-t4">Recomendação</div><div class="gui-par">É definida pela <b>equipe de análise, papel a papel</b>. Não existe regra automática por faixa de potencial.</div>
      <div class="gui-gl-r"><span><i class="gui-pc gui-compra">Compra</i></span><span>Relação favorável entre risco e retorno no horizonte de 12 meses.</span></div>
      <div class="gui-gl-r"><span><i class="gui-pc gui-neutro">Neutro</i></span><span>Sem vantagem clara em comprar ou vender ao preço atual.</span></div>
      <div class="gui-gl-r"><span><i class="gui-pc gui-venda">Venda</i></span><span>Relação desfavorável entre risco e retorno ao preço atual.</span></div>
      <div class="gui-gl-r"><span style="padding-left:5px;color:#b3bcc4">–</span><span>Companhia coberta, ainda sem recomendação nesta edição.</span></div>
      <div class="gui-t4">Preço-alvo</div><div class="gui-par">Valor estimado por ação para os próximos 12 meses. O guia mostra a <b>mediana dos alvos em reais das casas de análise com cobertura</b> (consenso). Casa sem relatório há mais de um ano sai da conta.</div><div class="gui-par" style="margin:0"><i class="gui-dmd"></i>Quando a equipe <b>escolhe o alvo</b>, ele substitui o consenso e vem com esta marca. A letra ao lado diz a origem: <b>c</b> alvo de uma casa específica, <b>m</b> média das casas, <b>r</b> revisão mais recente, <b>d</b> mediana fixada numa data. Sem letra, alvo próprio da equipe. A casa e a data do relatório ficam registradas na edição.</div>
      <div class="gui-t4">Fontes</div><div class="gui-par" style="margin:0">Preços, volume e proventos: B3. Demonstrações financeiras: CVM. Consenso: acervo de relatórios das casas de análise.</div>
    </div><div class="gui-gl-cols">${GLOSSARIO.map(([t, tx]) => `<div class="gui-gl"><b>${t}</b><div class="gui-par">${tx}</div></div>`).join('')}</div></div>
    ${pe(d, total - 1, total, 'As companhias estão agrupadas por setor para permitir a comparação entre pares.')}</div>`;

  // disclaimer
  const disc = `<div class="gui-pg gui-pg-int">${agua}${topo(d)}<div class="gui-pg-h2" role="heading" aria-level="2">Disclaimer</div>
    <div class="gui-dc-grade"><div class="gui-dc-txt">${disclaimer(d.hoje)}</div>
      <div class="gui-dc-cx"><div class="gui-t4">Sobre esta edição</div><dl><dt>Edição</dt><dd>${esc(d.edicao.mes)}</dd><dt>Elaborado em</dt><dd>${dataBR(d.hoje)}</dd><dt>Preços de</dt><dd>${dataBR(d.precosDe)}</dd><dt>Cobertura</dt><dd>${tot} companhias</dd><dt>Setores</dt><dd>${grupos.length}</dd></dl><div class="gui-par">${MARCA.produto} ${MARCA.selo}<br>${MARCA.casa}</div></div></div>
    ${pe(d, total, total, 'Rentabilidade passada não representa garantia de rentabilidade futura.')}</div>`;

  const paginas = [
    ...(capas ? [{ rotulo: 'Capa', html: capa }] : []),
    ...tabs.map((html, i) => ({ rotulo: `Tabela ${i + 1} de ${tabs.length}`, html })),
    { rotulo: 'Glossário e metodologia', html: gloss },
    { rotulo: 'Disclaimer', html: disc },
  ];
  return { paginas, total, tabelas: tabs.length, comCapa: !!capas, ids: d.ids };
}

/** As folhas empilhadas, com o rótulo de cada uma (some na impressão). `ids`: o mesmo prefixo dado a `paginasDoGuia`. */
export function folhasHtml(paginas, ids = 'gui') {
  return `${simbolos(ids)}<div class="gui-pdf-mesa">${paginas.map((p, i) => `<div class="gui-pg-cx"><div class="gui-pg-rot"><span>${i + 1} · ${esc(p.rotulo)}</span><span>297 × 210 mm</span></div>${p.html}</div>`).join('')}</div>`;
}
