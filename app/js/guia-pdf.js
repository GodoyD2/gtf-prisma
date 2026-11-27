// Guia de Ações e Guia de BDRs: as páginas do documento (A4 paisagem), como HTML.
// O que muda entre os dois (título, colunas, glossário, nota da tabela) está em DOC, por `livro`.
//
// Sem DOM e sem estado: recebe as linhas da edição e devolve as folhas. A aba
// PDF da tela mostra essas folhas, e "Gerar PDF" imprime as mesmas (a cópia vai
// para o body por app/js/impressao.js). Capa, tabelas sem partir setor pequeno,
// glossário e disclaimer. Rascunho sai com marca d'água; edição publicada, sem.

import {
  REC, ok, T, n0, n1, n2, dataBR, fPreco, fPct, valorDe, temProprio, alvoDe, potencialDe, contagens, agrupar,
  rotuloDeFonte,
} from './guia-regras.js';

/* MARCA. Nome e assinatura num lugar só: num rebranding, muda aqui e no bloco de marca do guia.css. */
export const MARCA = {
  produto: 'The Link',
  selo: 'Research',
  casa: 'The Link · GTF Capital',
  // Logo do Research: "Múltiplo" (T/L, nov/2026), assinatura em linha. Só paths (sai vetorial na impressão). Sem transform/filter/mask.
  logoNegativo: `<path fill="#FFFFFF" d="M0 10L81.72 10L81.72 23.54L48.55 23.54L48.55 110L33.18 110L33.18 23.54L0 23.54ZM91.81 10L106.88 10L106.88 51.7L158.46 51.7L158.46 10L173.53 10L173.53 110L158.46 110L158.46 65.51L106.88 65.51L106.88 110L91.81 110ZM190.93 10L262.4 10L262.4 23.54L206 23.54L206 51.7L257.04 51.7L257.04 64.95L206 64.95L206 96.46L261.95 96.46L261.95 110L190.93 110ZM275 10L281.08 10L281.08 104.48L333.4 104.48L333.4 110L275 110ZM345.58 10L351.66 10L351.66 110L345.58 110ZM369.89 10L377.39 10L426.89 81.82L439.93 101.87L439.93 10L446.01 10L446.01 110L438.57 110L388.97 38.03L375.84 17.76L375.84 110L369.89 110ZM464.22 10L470.3 10L470.3 69.25L532.65 10L540.7 10L496.24 52.15L541.52 110L534.04 110L491.85 56.1L470.3 76.49L470.3 110L464.22 110Z"/><path d="M558.64 120L566.43 120L624.96 0L617.17 0Z" fill="#7C97FF"/><path fill="#FFFFFF" d="M618.69 60L639.05 60C646.29 60 652.37 65.46 653.14 72.66C653.92 79.86 649.15 86.5 642.07 88.04L655.58 110L649.88 110L636.57 88.37L623.61 88.37L623.61 110L618.69 110ZM623.61 64.44L623.61 83.84L639.05 83.84C644.16 83.84 648.31 79.5 648.31 74.14C648.31 68.79 644.16 64.44 639.05 64.44ZM668.34 60L701.26 60L701.26 64.44L673.26 64.44L673.26 81.99L698.79 81.99L698.79 86.33L673.26 86.33L673.26 105.57L701.05 105.57L701.05 110L668.34 110ZM740.25 64.25C737.26 60.94 732.83 59.4 728.44 59.4C724.38 59.4 720.25 60.53 717 63.01C713.92 65.37 711.92 68.79 711.92 72.72C711.88 81.29 721.05 84.05 727.68 86.3C730.57 87.29 734.29 88.54 736.8 90.27C738.95 91.75 740.22 93.5 740.24 96.17C740.24 98.95 738.9 101.35 736.8 103.12C734.23 105.3 730.81 106.29 727.48 106.29C723.65 106.29 719.84 104.74 717.45 101.69L713.85 104.52C717.09 108.66 722.33 110.6 727.48 110.61C731.82 110.6 736.23 109.36 739.67 106.65C742.94 104.08 745.02 100.39 745.02 96.17C745.06 87.13 736.38 84.03 729.27 81.6C726.41 80.63 722.59 79.41 720.05 77.82C718.1 76.6 716.73 75.14 716.7 72.72C716.7 70.25 717.94 68.13 719.82 66.58C722.21 64.6 725.38 63.71 728.44 63.71C731.61 63.71 734.71 64.94 736.85 67.31ZM757.53 60L790.45 60L790.45 64.44L762.45 64.44L762.45 81.99L787.98 81.99L787.98 86.33L762.45 86.33L762.45 105.57L790.24 105.57L790.24 110L757.53 110ZM820.15 60L826.2 60L845.91 110L840.57 110L835.95 98.28L810.4 98.28L805.78 110L800.45 110ZM823.18 65.87L812.12 93.93L834.24 93.93ZM858.02 60L878.36 60C885.61 60 891.69 65.46 892.47 72.66C893.24 79.86 888.47 86.5 881.39 88.04L894.9 110L889.2 110L875.89 88.37L862.93 88.37L862.93 110L858.02 110ZM862.93 64.44L862.93 83.84L878.36 83.84C883.48 83.84 887.63 79.5 887.63 74.14C887.63 68.79 883.48 64.44 878.36 64.44ZM949.88 67.96C942.8 60.03 931.58 57.3 921.66 61.08C911.73 64.87 905.18 74.39 905.18 85C905.18 95.62 911.73 105.14 921.66 108.92C931.58 112.71 942.8 109.98 949.88 102.05L946.32 98.88C940.69 105.55 931.62 107.92 923.57 104.83C915.53 101.74 910.19 93.83 910.19 85C910.19 76.17 915.53 68.27 923.57 65.18C931.62 62.09 940.69 64.46 946.32 71.13ZM961.22 60L966.14 60L966.14 82.04L995.26 82.04L995.26 60L1000.18 60L1000.18 110L995.26 110L995.26 86.57L966.14 86.57L966.14 110L961.22 110Z"/>`,
  logoCor: `<path fill="#0B0D12" d="M0 10L81.72 10L81.72 23.54L48.55 23.54L48.55 110L33.18 110L33.18 23.54L0 23.54ZM91.81 10L106.88 10L106.88 51.7L158.46 51.7L158.46 10L173.53 10L173.53 110L158.46 110L158.46 65.51L106.88 65.51L106.88 110L91.81 110ZM190.93 10L262.4 10L262.4 23.54L206 23.54L206 51.7L257.04 51.7L257.04 64.95L206 64.95L206 96.46L261.95 96.46L261.95 110L190.93 110ZM275 10L281.08 10L281.08 104.48L333.4 104.48L333.4 110L275 110ZM345.58 10L351.66 10L351.66 110L345.58 110ZM369.89 10L377.39 10L426.89 81.82L439.93 101.87L439.93 10L446.01 10L446.01 110L438.57 110L388.97 38.03L375.84 17.76L375.84 110L369.89 110ZM464.22 10L470.3 10L470.3 69.25L532.65 10L540.7 10L496.24 52.15L541.52 110L534.04 110L491.85 56.1L470.3 76.49L470.3 110L464.22 110Z"/><path d="M558.64 120L566.43 120L624.96 0L617.17 0Z" fill="#2450F0"/><path fill="#0B0D12" d="M618.69 60L639.05 60C646.29 60 652.37 65.46 653.14 72.66C653.92 79.86 649.15 86.5 642.07 88.04L655.58 110L649.88 110L636.57 88.37L623.61 88.37L623.61 110L618.69 110ZM623.61 64.44L623.61 83.84L639.05 83.84C644.16 83.84 648.31 79.5 648.31 74.14C648.31 68.79 644.16 64.44 639.05 64.44ZM668.34 60L701.26 60L701.26 64.44L673.26 64.44L673.26 81.99L698.79 81.99L698.79 86.33L673.26 86.33L673.26 105.57L701.05 105.57L701.05 110L668.34 110ZM740.25 64.25C737.26 60.94 732.83 59.4 728.44 59.4C724.38 59.4 720.25 60.53 717 63.01C713.92 65.37 711.92 68.79 711.92 72.72C711.88 81.29 721.05 84.05 727.68 86.3C730.57 87.29 734.29 88.54 736.8 90.27C738.95 91.75 740.22 93.5 740.24 96.17C740.24 98.95 738.9 101.35 736.8 103.12C734.23 105.3 730.81 106.29 727.48 106.29C723.65 106.29 719.84 104.74 717.45 101.69L713.85 104.52C717.09 108.66 722.33 110.6 727.48 110.61C731.82 110.6 736.23 109.36 739.67 106.65C742.94 104.08 745.02 100.39 745.02 96.17C745.06 87.13 736.38 84.03 729.27 81.6C726.41 80.63 722.59 79.41 720.05 77.82C718.1 76.6 716.73 75.14 716.7 72.72C716.7 70.25 717.94 68.13 719.82 66.58C722.21 64.6 725.38 63.71 728.44 63.71C731.61 63.71 734.71 64.94 736.85 67.31ZM757.53 60L790.45 60L790.45 64.44L762.45 64.44L762.45 81.99L787.98 81.99L787.98 86.33L762.45 86.33L762.45 105.57L790.24 105.57L790.24 110L757.53 110ZM820.15 60L826.2 60L845.91 110L840.57 110L835.95 98.28L810.4 98.28L805.78 110L800.45 110ZM823.18 65.87L812.12 93.93L834.24 93.93ZM858.02 60L878.36 60C885.61 60 891.69 65.46 892.47 72.66C893.24 79.86 888.47 86.5 881.39 88.04L894.9 110L889.2 110L875.89 88.37L862.93 88.37L862.93 110L858.02 110ZM862.93 64.44L862.93 83.84L878.36 83.84C883.48 83.84 887.63 79.5 887.63 74.14C887.63 68.79 883.48 64.44 878.36 64.44ZM949.88 67.96C942.8 60.03 931.58 57.3 921.66 61.08C911.73 64.87 905.18 74.39 905.18 85C905.18 95.62 911.73 105.14 921.66 108.92C931.58 112.71 942.8 109.98 949.88 102.05L946.32 98.88C940.69 105.55 931.62 107.92 923.57 104.83C915.53 101.74 910.19 93.83 910.19 85C910.19 76.17 915.53 68.27 923.57 65.18C931.62 62.09 940.69 64.46 946.32 71.13ZM961.22 60L966.14 60L966.14 82.04L995.26 82.04L995.26 60L1000.18 60L1000.18 110L995.26 110L995.26 86.57L966.14 86.57L966.14 110L961.22 110Z"/>`,
  // Outras assinaturas do Múltiplo (pacote em The-Link-Research_Multiplo_pacote-final): a faixa é a própria assinatura em linha.
  faixaCor: `<path fill="#0B0D12" d="M0 10L81.72 10L81.72 23.54L48.55 23.54L48.55 110L33.18 110L33.18 23.54L0 23.54ZM91.81 10L106.88 10L106.88 51.7L158.46 51.7L158.46 10L173.53 10L173.53 110L158.46 110L158.46 65.51L106.88 65.51L106.88 110L91.81 110ZM190.93 10L262.4 10L262.4 23.54L206 23.54L206 51.7L257.04 51.7L257.04 64.95L206 64.95L206 96.46L261.95 96.46L261.95 110L190.93 110ZM275 10L281.08 10L281.08 104.48L333.4 104.48L333.4 110L275 110ZM345.58 10L351.66 10L351.66 110L345.58 110ZM369.89 10L377.39 10L426.89 81.82L439.93 101.87L439.93 10L446.01 10L446.01 110L438.57 110L388.97 38.03L375.84 17.76L375.84 110L369.89 110ZM464.22 10L470.3 10L470.3 69.25L532.65 10L540.7 10L496.24 52.15L541.52 110L534.04 110L491.85 56.1L470.3 76.49L470.3 110L464.22 110Z"/><path d="M558.64 120L566.43 120L624.96 0L617.17 0Z" fill="#2450F0"/><path fill="#0B0D12" d="M618.69 60L639.05 60C646.29 60 652.37 65.46 653.14 72.66C653.92 79.86 649.15 86.5 642.07 88.04L655.58 110L649.88 110L636.57 88.37L623.61 88.37L623.61 110L618.69 110ZM623.61 64.44L623.61 83.84L639.05 83.84C644.16 83.84 648.31 79.5 648.31 74.14C648.31 68.79 644.16 64.44 639.05 64.44ZM668.34 60L701.26 60L701.26 64.44L673.26 64.44L673.26 81.99L698.79 81.99L698.79 86.33L673.26 86.33L673.26 105.57L701.05 105.57L701.05 110L668.34 110ZM740.25 64.25C737.26 60.94 732.83 59.4 728.44 59.4C724.38 59.4 720.25 60.53 717 63.01C713.92 65.37 711.92 68.79 711.92 72.72C711.88 81.29 721.05 84.05 727.68 86.3C730.57 87.29 734.29 88.54 736.8 90.27C738.95 91.75 740.22 93.5 740.24 96.17C740.24 98.95 738.9 101.35 736.8 103.12C734.23 105.3 730.81 106.29 727.48 106.29C723.65 106.29 719.84 104.74 717.45 101.69L713.85 104.52C717.09 108.66 722.33 110.6 727.48 110.61C731.82 110.6 736.23 109.36 739.67 106.65C742.94 104.08 745.02 100.39 745.02 96.17C745.06 87.13 736.38 84.03 729.27 81.6C726.41 80.63 722.59 79.41 720.05 77.82C718.1 76.6 716.73 75.14 716.7 72.72C716.7 70.25 717.94 68.13 719.82 66.58C722.21 64.6 725.38 63.71 728.44 63.71C731.61 63.71 734.71 64.94 736.85 67.31ZM757.53 60L790.45 60L790.45 64.44L762.45 64.44L762.45 81.99L787.98 81.99L787.98 86.33L762.45 86.33L762.45 105.57L790.24 105.57L790.24 110L757.53 110ZM820.15 60L826.2 60L845.91 110L840.57 110L835.95 98.28L810.4 98.28L805.78 110L800.45 110ZM823.18 65.87L812.12 93.93L834.24 93.93ZM858.02 60L878.36 60C885.61 60 891.69 65.46 892.47 72.66C893.24 79.86 888.47 86.5 881.39 88.04L894.9 110L889.2 110L875.89 88.37L862.93 88.37L862.93 110L858.02 110ZM862.93 64.44L862.93 83.84L878.36 83.84C883.48 83.84 887.63 79.5 887.63 74.14C887.63 68.79 883.48 64.44 878.36 64.44ZM949.88 67.96C942.8 60.03 931.58 57.3 921.66 61.08C911.73 64.87 905.18 74.39 905.18 85C905.18 95.62 911.73 105.14 921.66 108.92C931.58 112.71 942.8 109.98 949.88 102.05L946.32 98.88C940.69 105.55 931.62 107.92 923.57 104.83C915.53 101.74 910.19 93.83 910.19 85C910.19 76.17 915.53 68.27 923.57 65.18C931.62 62.09 940.69 64.46 946.32 71.13ZM961.22 60L966.14 60L966.14 82.04L995.26 82.04L995.26 60L1000.18 60L1000.18 110L995.26 110L995.26 86.57L966.14 86.57L966.14 110L961.22 110Z"/>`,
  faixaNegativo: `<path fill="#FFFFFF" d="M0 10L81.72 10L81.72 23.54L48.55 23.54L48.55 110L33.18 110L33.18 23.54L0 23.54ZM91.81 10L106.88 10L106.88 51.7L158.46 51.7L158.46 10L173.53 10L173.53 110L158.46 110L158.46 65.51L106.88 65.51L106.88 110L91.81 110ZM190.93 10L262.4 10L262.4 23.54L206 23.54L206 51.7L257.04 51.7L257.04 64.95L206 64.95L206 96.46L261.95 96.46L261.95 110L190.93 110ZM275 10L281.08 10L281.08 104.48L333.4 104.48L333.4 110L275 110ZM345.58 10L351.66 10L351.66 110L345.58 110ZM369.89 10L377.39 10L426.89 81.82L439.93 101.87L439.93 10L446.01 10L446.01 110L438.57 110L388.97 38.03L375.84 17.76L375.84 110L369.89 110ZM464.22 10L470.3 10L470.3 69.25L532.65 10L540.7 10L496.24 52.15L541.52 110L534.04 110L491.85 56.1L470.3 76.49L470.3 110L464.22 110Z"/><path d="M558.64 120L566.43 120L624.96 0L617.17 0Z" fill="#7C97FF"/><path fill="#FFFFFF" d="M618.69 60L639.05 60C646.29 60 652.37 65.46 653.14 72.66C653.92 79.86 649.15 86.5 642.07 88.04L655.58 110L649.88 110L636.57 88.37L623.61 88.37L623.61 110L618.69 110ZM623.61 64.44L623.61 83.84L639.05 83.84C644.16 83.84 648.31 79.5 648.31 74.14C648.31 68.79 644.16 64.44 639.05 64.44ZM668.34 60L701.26 60L701.26 64.44L673.26 64.44L673.26 81.99L698.79 81.99L698.79 86.33L673.26 86.33L673.26 105.57L701.05 105.57L701.05 110L668.34 110ZM740.25 64.25C737.26 60.94 732.83 59.4 728.44 59.4C724.38 59.4 720.25 60.53 717 63.01C713.92 65.37 711.92 68.79 711.92 72.72C711.88 81.29 721.05 84.05 727.68 86.3C730.57 87.29 734.29 88.54 736.8 90.27C738.95 91.75 740.22 93.5 740.24 96.17C740.24 98.95 738.9 101.35 736.8 103.12C734.23 105.3 730.81 106.29 727.48 106.29C723.65 106.29 719.84 104.74 717.45 101.69L713.85 104.52C717.09 108.66 722.33 110.6 727.48 110.61C731.82 110.6 736.23 109.36 739.67 106.65C742.94 104.08 745.02 100.39 745.02 96.17C745.06 87.13 736.38 84.03 729.27 81.6C726.41 80.63 722.59 79.41 720.05 77.82C718.1 76.6 716.73 75.14 716.7 72.72C716.7 70.25 717.94 68.13 719.82 66.58C722.21 64.6 725.38 63.71 728.44 63.71C731.61 63.71 734.71 64.94 736.85 67.31ZM757.53 60L790.45 60L790.45 64.44L762.45 64.44L762.45 81.99L787.98 81.99L787.98 86.33L762.45 86.33L762.45 105.57L790.24 105.57L790.24 110L757.53 110ZM820.15 60L826.2 60L845.91 110L840.57 110L835.95 98.28L810.4 98.28L805.78 110L800.45 110ZM823.18 65.87L812.12 93.93L834.24 93.93ZM858.02 60L878.36 60C885.61 60 891.69 65.46 892.47 72.66C893.24 79.86 888.47 86.5 881.39 88.04L894.9 110L889.2 110L875.89 88.37L862.93 88.37L862.93 110L858.02 110ZM862.93 64.44L862.93 83.84L878.36 83.84C883.48 83.84 887.63 79.5 887.63 74.14C887.63 68.79 883.48 64.44 878.36 64.44ZM949.88 67.96C942.8 60.03 931.58 57.3 921.66 61.08C911.73 64.87 905.18 74.39 905.18 85C905.18 95.62 911.73 105.14 921.66 108.92C931.58 112.71 942.8 109.98 949.88 102.05L946.32 98.88C940.69 105.55 931.62 107.92 923.57 104.83C915.53 101.74 910.19 93.83 910.19 85C910.19 76.17 915.53 68.27 923.57 65.18C931.62 62.09 940.69 64.46 946.32 71.13ZM961.22 60L966.14 60L966.14 82.04L995.26 82.04L995.26 60L1000.18 60L1000.18 110L995.26 110L995.26 86.57L966.14 86.57L966.14 110L961.22 110Z"/>`,
  empilhadoCor: `<path d="M0 0H53.94V8.94H32.04V66H21.9V8.94H0Z" fill="#0B0D12"/><path d="M15.16 120L22.95 120L81.48 0L73.69 0Z" fill="#2450F0"/><path d="M64.59 54H68.61V116.36H103.14V120H64.59Z" fill="#0B0D12"/><path fill="#0B0D12" d="M143.14 0L201.98 0L201.98 9.75L178.09 9.75L178.09 72L167.03 72L167.03 9.75L143.14 9.75ZM209.24 0L220.09 0L220.09 30.02L257.23 30.02L257.23 0L268.08 0L268.08 72L257.23 72L257.23 39.97L220.09 39.97L220.09 72L209.24 72ZM280.61 0L332.07 0L332.07 9.75L291.46 9.75L291.46 30.02L328.21 30.02L328.21 39.56L291.46 39.56L291.46 62.25L331.74 62.25L331.74 72L280.61 72ZM341.14 0L345.52 0L345.52 68.03L383.19 68.03L383.19 72L341.14 72ZM391.96 0L396.33 0L396.33 72L391.96 72ZM409.46 0L414.86 0L450.5 51.71L459.89 66.15L459.89 0L464.27 0L464.27 72L458.91 72L423.2 20.18L413.74 5.59L413.74 72L409.46 72ZM477.38 0L481.75 0L481.75 42.66L526.65 0L532.44 0L500.43 30.35L533.03 72L527.65 72L497.27 33.19L481.75 47.87L481.75 72L477.38 72Z"/><path fill="#0B0D12" d="M143.14 93L154.13 93C158.04 93 161.32 95.95 161.74 99.84C162.16 103.73 159.58 107.31 155.76 108.14L163.06 120L159.98 120L152.79 108.32L145.8 108.32L145.8 120L143.14 120ZM145.8 95.4L145.8 105.88L154.13 105.88C156.89 105.88 159.13 103.53 159.13 100.64C159.13 97.74 156.89 95.4 154.13 95.4ZM196.22 93L213.99 93L213.99 95.4L198.87 95.4L198.87 104.87L212.66 104.87L212.66 107.22L198.87 107.22L198.87 117.61L213.88 117.61L213.88 120L196.22 120ZM261.32 95.29C259.71 93.51 257.31 92.68 254.94 92.68C252.75 92.68 250.52 93.28 248.77 94.63C247.1 95.9 246.02 97.74 246.02 99.87C246 104.5 250.95 105.98 254.53 107.2C256.09 107.74 258.1 108.41 259.46 109.34C260.61 110.14 261.3 111.09 261.31 112.53C261.31 114.03 260.59 115.33 259.46 116.29C258.07 117.46 256.22 118 254.42 118C252.36 118 250.3 117.16 249.01 115.51L247.06 117.04C248.81 119.27 251.64 120.32 254.42 120.33C256.77 120.32 259.15 119.65 261 118.19C262.77 116.8 263.9 114.81 263.9 112.53C263.92 107.65 259.23 105.98 255.39 104.67C253.85 104.14 251.78 103.48 250.41 102.62C249.36 101.97 248.62 101.17 248.6 99.87C248.6 98.54 249.27 97.39 250.29 96.55C251.58 95.49 253.29 95.01 254.94 95.01C256.65 95.01 258.33 95.67 259.48 96.95ZM296.92 93L314.7 93L314.7 95.4L299.58 95.4L299.58 104.87L313.36 104.87L313.36 107.22L299.58 107.22L299.58 117.61L314.58 117.61L314.58 120L296.92 120ZM357.01 93L360.27 93L370.92 120L368.03 120L365.54 113.67L351.74 113.67L349.25 120L346.37 120ZM358.64 96.17L352.67 111.32L364.61 111.32ZM403.72 93L414.71 93C418.62 93 421.91 95.95 422.33 99.84C422.74 103.73 420.17 107.31 416.34 108.14L423.64 120L420.56 120L413.37 108.32L406.38 108.32L406.38 120L403.72 120ZM406.38 95.4L406.38 105.88L414.71 105.88C417.48 105.88 419.71 103.53 419.71 100.64C419.71 97.74 417.48 95.4 414.71 95.4ZM479.6 97.3C475.78 93.02 469.71 91.54 464.36 93.59C459 95.63 455.46 100.77 455.46 106.5C455.46 112.24 459 117.37 464.36 119.42C469.71 121.46 475.78 119.99 479.6 115.71L477.67 113.99C474.64 117.6 469.74 118.88 465.39 117.21C461.05 115.54 458.17 111.27 458.17 106.5C458.17 101.73 461.05 97.47 465.39 95.8C469.74 94.13 474.64 95.41 477.67 99.01ZM511.99 93L514.65 93L514.65 104.9L530.38 104.9L530.38 93L533.03 93L533.03 120L530.38 120L530.38 107.35L514.65 107.35L514.65 120L511.99 120Z"/>`,
  simbolo: `<path d="M0 0H53.94V8.94H32.04V66H21.9V8.94H0Z" fill="#0B0D12"/><path d="M15.16 120L22.95 120L81.48 0L73.69 0Z" fill="#2450F0"/><path d="M64.59 54H68.61V116.36H103.14V120H64.59Z" fill="#0B0D12"/>`,
  caixa: { horizontal: '0 0 1000.18 120', faixa: '0 0 1000.18 120', empilhado: '0 0 533.03 120', simbolo: '0 0 103.14 120' },
  // Capa do PDF: 'a' feixe (faixa escura no alto, planos em sangria), 'b' editorial (toda clara), 'c' prisma (símbolo gigante à esquerda).
  // Para ver outra sem mexer aqui: /?capa=a#/guia/imprimir (o ?capa= tem de vir antes do #; a forma #/guia/imprimir?capa=a não funciona).
  capa: 'b',
  // Sem capa desde 11/11/2026 (pedido da equipe): o PDF abre direto na tabela. A data de elaboração
  // segue no topo de cada página e no disclaimer. Para voltar, `comCapa: true`.
  // O PDF do site público é outro caso (27/11/2026, pedido do dono): quem o gera pede `capa: 'livro'` e entrega a arte
  // do relatório em `arte` (scripts/site-guias-pdf.mjs). O Guia interno não pede, e segue abrindo na tabela.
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
  return `<header class="gui-pg-topo">${logoSvg("gui-logo-topo", MARCA.logoCor)}<div class="gui-tt">${docDe(d).titulo}<span>${esc(d.edicao.mes)}</span></div><div class="gui-dt"><b>Relatório elaborado em ${dataBR(d.hoje)}</b>Preços de fechamento de ${dataBR(d.precosDe)}</div></header>`;
}
function pe(d, n, tot, nota) {
  return `<footer class="gui-pg-pe"><span>${nota}</span><span>${MARCA.produto} ${MARCA.selo} · ${docDe(d).titulo} · ${esc(d.edicao.mes)} · <b>${n}</b> de ${tot}</span></footer>`;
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
  return `<div class="gui-pl"><span class="gui-nm">${esc(r.nome)}</span><span class="gui-tk">${esc(r.t)}</span><span class="gui-n">${fPreco(r.p)}</span><span class="gui-n">${fPreco(alvoDe(r))}</span><span class="gui-n${cor(up)}">${fPct(up)}</span><span>${rec}</span><span class="gui-n">${mi0(v('vm'))}</span><span class="gui-n">${mi1(v('liq'))}</span><span class="gui-n${neg(v('l'))}">${mi0(v('l'))}</span><span class="gui-n${neg(v('roe'))}">${fPct(v('roe'), false)}</span><span class="gui-n${neg(v('pl'))}">${d1(v('pl'))}</span><span class="gui-n${neg(v('pvp'))}">${d2(v('pvp'))}</span><span class="gui-n${neg(v('ev'))}">${d1(v('ev'))}</span><span class="gui-n${ok(v('dy')) ? '' : ' gui-tr'}">${fPct(v('dy'), false)}</span><span class="gui-n${ok(v('dle')) ? '' : ' gui-tr'}">${d1(v('dle'))}</span><span class="gui-n${ok(v('dbp')) ? '' : ' gui-tr'}">${d2(v('dbp'))}</span><span class="gui-n${cor(v('ytd'))}">${fPct(v('ytd'))}</span><span class="gui-n${cor(v('a1'))}">${fPct(v('a1'))}</span></div>`;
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

// ------------------------------------------------------------ Guia de BDRs

const PDF_COLS_BDRS = '170px 62px 62px 70px 74px 72px 92px 80px 64px 66px 70px 76px 74px';

function linhaDeBdr(r) {
  const up = potencialDe(r);
  const cor = (v) => (!ok(v) ? ' gui-tr' : v < 0 ? ' gui-ng' : v > 0 ? ' gui-ps' : '');
  const tr = (v) => (ok(v) ? '' : ' gui-tr');
  const mi1 = (v) => (ok(v) ? n1.format(v / 1e6) : T);
  const rec = r.rec ? `<i class="gui-pc gui-${REC[r.rec].c}">${REC[r.rec].r}</i>` : '<i class="gui-tr" style="font-style:normal;padding-left:6px">–</i>';
  return `<div class="gui-pl"><span class="gui-nm">${esc(r.nome)}</span><span class="gui-tk">${esc(r.t)}</span><span>${esc(r.us || T)}</span><span class="gui-n">${fPreco(r.p)}</span><span class="gui-n">${fPreco(alvoDe(r))}</span><span class="gui-n${cor(up)}">${fPct(up)}</span><span>${rec}</span><span class="gui-n${tr(r.liq)}">${mi1(r.liq)}</span><span class="gui-n${cor(r.m1)}">${fPct(r.m1)}</span><span class="gui-n${cor(r.ytd)}">${fPct(r.ytd)}</span><span class="gui-n${cor(r.a1)}">${fPct(r.a1)}</span><span class="gui-n${tr(r.vol)}">${fPct(r.vol, false)}</span><span class="gui-n${tr(r.dmax)}">${fPct(r.dmax)}</span></div>`;
}

const GLOSSARIO_BDRS = [
  ['BDR', 'Brazilian Depositary Receipt: certificado negociado na B3 que representa ação de empresa listada fora do Brasil. Cada programa tem a sua proporção entre BDR e ação lá fora.'],
  ['Código e lá fora', 'Código do BDR na B3 e o da ação na bolsa de origem.'],
  ['Preço', 'Fechamento do BDR na B3, em reais, no pregão indicado no cabeçalho. Carrega o preço da ação lá fora e o câmbio.'],
  ['Potencial', 'Preço-alvo dividido pelo preço, menos um. Depende de projeções, que mudam com o cenário, com o câmbio e com as premissas de cada companhia.'],
  ['Volume médio', 'Volume financeiro médio por dia do BDR na B3 nos últimos dois meses. Em milhões de reais.'],
  ['Desempenho', 'Variação do preço do BDR em 1 mês, no ano e em 12 meses, em reais: soma o movimento da ação lá fora e o do dólar. Ajustada por desdobramento e grupamento.'],
  ['Volatilidade', 'Desvio padrão dos retornos diários do BDR em 12 meses, anualizado.'],
  ['Da máxima', 'Distância do preço até o maior fechamento das últimas 52 semanas.'],
  ['Traço (–)', 'Indicador que não se aplica ao papel ou que não pôde ser calculado.'],
];

/*
 * O que muda entre os documentos. Para BDR não há valor de mercado nem múltiplo (a B3 descreve o
 * programa de BDR, não a companhia lá fora): a tabela é preço, alvo, recomendação, liquidez,
 * desempenho e risco.
 */
const DOC = {
  acoes: {
    titulo: 'Guia de Ações', cols: PDF_COLS, linha: (r) => linhaDaTabela(r), glossario: GLOSSARIO,
    grupos: [[2, ''], [3, 'Preço e alvo, em R$'], [1, ''], [2, 'Tamanho, em R$ milhões'], [2, 'Resultado de 12 meses'], [4, 'Múltiplos'], [2, 'Endividamento'], [2, 'Desempenho']],
    cabecalho: ['Companhia', 'Código', '#Preço', '#Preço-alvo', '#Potencial', 'Recomendação', '#Valor de mercado', '#Vol. médio', '#Lucro líquido', '#ROE', '#P/L', '#P/VPA', '#EV/EBITDA', '#DY', '#DL/EBITDA', '#DB/PL', '#No ano', '#12 meses'],
    nota: 'Preço-alvo: mediana do consenso das casas ou alvo escolhido pela equipe (ver glossário). Indicadores de 12 meses a partir das demonstrações na CVM. DY com proventos de 12 meses. Volume médio de 2 meses.',
    alvo: 'Valor estimado por ação para os próximos 12 meses. O guia mostra a <b>mediana dos alvos em reais das casas de análise com cobertura</b> (consenso). Casa sem relatório há mais de um ano sai da conta.',
    fontes: 'Preços, volume e proventos: B3. Demonstrações financeiras: CVM. Consenso: acervo de relatórios das casas de análise.',
  },
  bdrs: {
    titulo: 'Guia de BDRs', cols: PDF_COLS_BDRS, linha: linhaDeBdr, glossario: GLOSSARIO_BDRS,
    grupos: [[3, ''], [3, 'Preço e alvo, em R$'], [1, ''], [1, 'Liquidez'], [3, 'Desempenho, em R$'], [2, 'Risco']],
    cabecalho: ['Companhia', 'Código', 'Lá fora', '#Preço', '#Preço-alvo', '#Potencial', 'Recomendação', '#Vol. médio', '#1 mês', '#No ano', '#12 meses', '#Volatilidade', '#Da máxima'],
    nota: 'Preço e alvo por BDR, em reais. Desempenho em reais, com o câmbio dentro. Volume médio de 2 meses, em R$ milhões. Volatilidade de 12 meses, anualizada.',
    alvo: 'Valor estimado por BDR para os próximos 12 meses, em reais. Quando há casas de análise com alvo em reais para o papel, o guia mostra a <b>mediana delas</b> até a equipe escolher outro.',
    fontes: 'Preços e volume: B3. Consenso, quando existe: acervo de relatórios das casas de análise.',
  },
};
const docDe = (d) => DOC[d?.livro] || DOC.acoes;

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
 * @param d { linhas, edicao: { id, mes }, hoje, precosDe, anterior, mudancas, rascunho, ids, capa, arte }
 *   `capa: 'livro'` põe na frente a capa do site, na tinta e com o desenho do relatório: `arte` é { svg, fundo }, de
 *   research/capas-arte.js, entregue por quem chama (este módulo roda no app interno, que não carrega a arte).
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
  const capaLivro = d.capa === 'livro';
  const capas = MARCA.comCapa || capaLivro ? 1 : 0;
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
  const tipo = capaLivro ? 'livro' : qualCapa(d.capa);
  const aguaC = (zona = '') => (d.rascunho ? `<div class="gui-agua${zona && ` gui-agua-${zona}`}">RASCUNHO</div>` : '');
  const prisma = `<svg class="gui-capa-prisma" viewBox="${MARCA.caixa.simbolo}" aria-hidden="true">${MARCA.simbolo}</svg>`;
  const doc = docDe(d);
  const kicker = '<div class="gui-capa-kicker">Guia mensal de cobertura</div>';
  const titulo = `<div class="gui-t1" role="heading" aria-level="1">${doc.titulo}</div><div class="gui-capa-mes">${esc(d.edicao.mes)}</div>`;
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
    b: () => `<div class="gui-pg gui-capa gui-capa-b">${aguaC()}<svg class="gui-cb-fita" viewBox="0 0 297 4" preserveAspectRatio="none" aria-hidden="true"><path fill="#0B0D12" d="M0 0H96L98.1 4H0Z"/><path fill="#2450F0" d="M96 0H203L205.1 4H98.1Z"/><path fill="#7C97FF" d="M203 0H297V4H205.1Z"/></svg>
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
    // livro · a capa do site: a folha inteira na tinta do relatório, o desenho dele à direita e os números da edição no pé.
    livro: () => `<div class="gui-pg gui-capa gui-capa-l"${d.arte?.fundo ? ` style="background:${esc(d.arte.fundo)}"` : ''}><div class="gui-cl-luz"></div>${d.arte?.svg || ''}${aguaC()}
    ${logoSvg('gui-logo-capa', MARCA.faixaNegativo, MARCA.caixa.faixa)}
    <div class="gui-cl-meio"><div class="gui-capa-kicker">Guia mensal de cobertura<b>${esc(d.edicao.mes)}</b>${d.rascunho ? '<i>Rascunho</i>' : ''}</div>
      <div class="gui-t1" role="heading" aria-level="1">${doc.titulo}</div></div>
    <div class="gui-cl-base">${meta}${dist}</div>
    ${peC(false)}</div>`,
  };
  const capa = capas ? CAPAS[tipo]() : '';

  // tabela
  // Cabeçalho: rótulo com # na frente é coluna numérica (alinhada à direita).
  const cabT = `<div class="gui-pt-g" style="--pc:${doc.cols}">${doc.grupos.map(([n, t]) => `<span style="grid-column:span ${n}"${t ? '' : ' class="gui-v"'}>${t}</span>`).join('')}</div>
    <div class="gui-pt-c" style="--pc:${doc.cols}">${doc.cabecalho.map((c) => (c.startsWith('#') ? `<span class="gui-n">${c.slice(1)}</span>` : `<span>${c}</span>`)).join('')}</div>`;
  const tabs = pags.map((pg, i) => `<div class="gui-pg gui-pg-int">${agua}${topo(d)}${cabT}<div class="gui-pg-corpo" style="--pc:${doc.cols}">${pg.map((b) => `<div class="gui-pf">${esc(b.g.nome)}${b.cont ? '<small>continuação</small>' : ''}<em>${b.g.linhas.length} ${b.g.linhas.length === 1 ? 'companhia' : 'companhias'}</em></div>${b.linhas.map(doc.linha).join('')}`).join('')}</div>${pe(d, i + 1 + capas, total, doc.nota)}</div>`);

  // glossário
  const gloss = `<div class="gui-pg gui-pg-int">${agua}${topo(d)}<div class="gui-pg-h2" role="heading" aria-level="2">Glossário e metodologia<small>Como ler cada coluna da tabela e de onde vem cada número.</small></div>
    <div class="gui-gl-grade"><div class="gui-gl-cx">
      <div class="gui-t4">Recomendação</div><div class="gui-par">É definida pela <b>equipe de análise, papel a papel</b>. Não existe regra automática por faixa de potencial.</div>
      <div class="gui-gl-r"><span><i class="gui-pc gui-compra">Compra</i></span><span>Relação favorável entre risco e retorno no horizonte de 12 meses.</span></div>
      <div class="gui-gl-r"><span><i class="gui-pc gui-neutro">Neutro</i></span><span>Sem vantagem clara em comprar ou vender ao preço atual.</span></div>
      <div class="gui-gl-r"><span><i class="gui-pc gui-venda">Venda</i></span><span>Relação desfavorável entre risco e retorno ao preço atual.</span></div>
      <div class="gui-gl-r"><span style="padding-left:5px;color:#b3bcc4">–</span><span>Companhia coberta, ainda sem recomendação nesta edição.</span></div>
      <div class="gui-t4">Preço-alvo</div><div class="gui-par">${doc.alvo}</div><div class="gui-par" style="margin:0">Quando a equipe <b>escolhe o alvo</b> (o de uma casa específica, a média das casas, a revisão mais recente, a mediana fixada numa data ou um alvo próprio), ele substitui o consenso. A casa e a data do relatório ficam registradas na edição.</div>
      <div class="gui-t4">Fontes</div><div class="gui-par" style="margin:0">${doc.fontes}</div>
    </div><div class="gui-gl-cols">${doc.glossario.map(([t, tx]) => `<div class="gui-gl"><b>${t}</b><div class="gui-par">${tx}</div></div>`).join('')}</div></div>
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
