import { newBusiness, storePath, withStore } from '../store.js';

interface Args {
  name?: string;
  token?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];
    if ((current === '--name' || current === '-n') && argv[index + 1]) {
      args.name = argv[index + 1];
      index += 1;
    } else if (current === '--token' && argv[index + 1]) {
      args.token = argv[index + 1];
      index += 1;
    } else if (!args.name && !current.startsWith('-')) {
      args.name = current;
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const name = (args.name ?? 'Mi colmado').trim().slice(0, 100);
  if (name.length < 2) {
    throw new Error('El nombre del negocio debe tener al menos 2 caracteres.');
  }
  if (args.token && (args.token.length < 16 || args.token.length > 256)) {
    throw new Error('El token debe tener entre 16 y 256 caracteres.');
  }

  const { business, token } = newBusiness({ name, token: args.token });

  await withStore((store) => {
    const duplicateName = Object.values(store.businesses).find(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicateName) {
      throw new Error(`Ya existe un negocio con el nombre "${name}".`);
    }
    store.businesses[business.key] = business;
  });

  console.log('');
  console.log('Negocio creado en el servidor de sincronización.');
  console.log(`  Nombre:  ${business.name}`);
  console.log(`  Clave:   ${business.key}`);
  console.log(`  Archivo: ${storePath()}`);
  console.log('');
  console.log('TOKEN (guárdalo ahora, no se vuelve a mostrar):');
  console.log('');
  console.log(`  ${token}`);
  console.log('');
  console.log('Siguiente paso: en la app entra a Ajustes > Sincronización,');
  console.log('pega la dirección del servidor y este token, y sincroniza una vez');
  console.log('desde la caja principal antes de unir otros dispositivos.');
  console.log('');
}

main().catch((error) => {
  console.error('No se pudo crear el negocio:', error instanceof Error ? error.message : error);
  process.exit(1);
});
