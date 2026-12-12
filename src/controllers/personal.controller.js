// Controlador CRUD de nómina de personal con carga horaria nula en administrativos y baja lógica en cascada.
const Personal = require('../models/Personal')
const Cargo = require('../models/Cargo')
const Auditoria = require('../models/Auditoria')
const { AppError } = require('../middlewares/error.middleware')

const PersonalController = {}

const ESTADOS_VALIDOS = new Set(['Activo', 'Licencia', 'Baja Lógica'])

function parsePositiveInt(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

function parseOptionalInt(val) {
  if (val === null || val === undefined || val === '') return null
  const n = Number(val)
  return Number.isInteger(n) && n >= 0 ? n : NaN
}

async function prepararDatosPersonal(body, existente = null) {
  const nombres = String(body.nombres ?? existente?.nombres ?? '').trim()
  const apellidoPaterno = String(body.apellido_paterno ?? existente?.apellido_paterno ?? '').trim()
  const apellidoMaterno = String(body.apellido_materno ?? existente?.apellido_materno ?? '').trim()
  const ci = String(body.ci ?? existente?.ci ?? '').trim()
  const rda = String(body.rda ?? existente?.rda ?? '').trim()

  if (!nombres || !apellidoPaterno) {
    throw new AppError('El nombre y apellido paterno son obligatorios.', 400)
  }
  if (!ci) {
    throw new AppError('La Cédula de Identidad (CI) es obligatoria.', 400)
  }
  if (!rda) {
    throw new AppError('El código RDA del funcionario es obligatorio.', 400)
  }

  const idCargo = parsePositiveInt(body.id_cargo ?? existente?.id_cargo ?? 2)
  if (!idCargo) {
    throw new AppError('Debe seleccionar un cargo institucional válido.', 400)
  }
  const cargo = await Cargo.getById(idCargo)
  if (!cargo) {
    throw new AppError('El cargo seleccionado no existe en el catálogo institucional.', 400)
  }

  const item = parseOptionalInt(body.item !== undefined ? body.item : existente?.item)
  if (Number.isNaN(item)) {
    throw new AppError('El número de ítem presupuestario debe ser un entero positivo.', 400)
  }

  const esAdministrativo = String(cargo.tipo_personal || '').toLowerCase() === 'administrativo'
  const cargaHoraria = esAdministrativo
    ? null
    : parseOptionalInt(
        body.carga_horaria !== undefined ? body.carga_horaria : existente?.carga_horaria,
      )
  if (!esAdministrativo && Number.isNaN(cargaHoraria)) {
    throw new AppError('La carga horaria debe ser un entero igual o mayor a cero.', 400)
  }

  const anosServicio = parseOptionalInt(
    body.anos_servicio !== undefined ? body.anos_servicio : existente?.anos_servicio ?? 0,
  )
  if (Number.isNaN(anosServicio) || anosServicio === null) {
    throw new AppError('Los años de servicio deben ser un entero igual o mayor a cero.', 400)
  }

  const estadoLaboral = String(body.estado_laboral ?? existente?.estado_laboral ?? 'Activo').trim()
  if (!ESTADOS_VALIDOS.has(estadoLaboral)) {
    throw new AppError('Estado laboral inválido. Valores permitidos: Activo, Licencia, Baja Lógica.', 400)
  }

  // Si llega 'nivel' sin 'servicio' (o cambiado desde el formulario), resolver codigo_servicio 3FN
  const servicioInput =
    body.nivel && body.nivel !== existente?.nivel && !body.servicio
      ? ''
      : body.servicio ?? existente?.servicio
  const servicio = await Personal.resolverCodigoServicio(servicioInput, body.nivel ?? existente?.nivel)

  return {
    id_cargo: idCargo,
    servicio,
    ci,
    rda,
    nombres,
    apellido_paterno: apellidoPaterno,
    apellido_materno: apellidoMaterno,
    celular: String(body.celular ?? existente?.celular ?? '').trim(),
    especialidad: String(body.especialidad ?? existente?.especialidad ?? '').trim(),
    formacion: String(body.formacion ?? existente?.formacion ?? 'Maestro Normalista').trim(),
    categoria: String(body.categoria ?? existente?.categoria ?? '0').trim(),
    anos_servicio: anosServicio,
    asignatura_grado: String(body.asignatura_grado ?? existente?.asignatura_grado ?? '').trim(),
    item,
    carga_horaria: cargaHoraria,
    estado_laboral: estadoLaboral,
  }
}

PersonalController.getAll = async (req, res, next) => {
  try {
    const { q = '', estado = '', tipo = '' } = req.query
    const personal = await Personal.getAll({ q, estado, tipo })
    return res.status(200).json({ ok: true, data: personal })
  } catch (err) {
    return next(err)
  }
}

PersonalController.getById = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de funcionario debe ser un entero positivo.', 400)
    }

    // RBAC: Docente solo puede consultar su propia ficha
    if (req.user.nombre_rol === 'Docente' && Number(req.user.id_personal) !== id) {
      throw new AppError('No tiene autorización para consultar la ficha de otro funcionario.', 403)
    }

    const persona = await Personal.getById(id)
    if (!persona) {
      throw new AppError('Funcionario no encontrado.', 404)
    }

    return res.status(200).json({ ok: true, data: persona })
  } catch (err) {
    return next(err)
  }
}

PersonalController.create = async (req, res, next) => {
  try {
    const datos = await prepararDatosPersonal(req.body || {})
    const dup = await Personal.existeDuplicado(datos)
    if (dup) {
      const etiquetas = {
        ci: `La Cédula de Identidad "${dup.valor}" ya se encuentra registrada en el sistema.`,
        rda: `El código RDA "${dup.valor}" ya se encuentra registrado para otro funcionario.`,
        item: `El ítem presupuestario "${dup.valor}" ya está asignado a otro funcionario.`,
      }
      throw new AppError(etiquetas[dup.campo], 409, { code: 'DUPLICATE_PERSONAL' })
    }

    const creado = await Personal.create(datos)
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Gestión de Personal',
      accion: 'INSERT',
      descripcion: `Registro de funcionario: ${creado.nombres} ${creado.apellido_paterno} (CI: ${creado.ci}, RDA: ${creado.rda}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(201).json({
      ok: true,
      message: 'Funcionario registrado correctamente.',
      data: creado,
    })
  } catch (err) {
    return next(err)
  }
}

PersonalController.update = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de funcionario debe ser un entero positivo.', 400)
    }

    const existente = await Personal.getById(id)
    if (!existente) {
      throw new AppError('No se encontró el funcionario para actualizar.', 404)
    }

    const datos = await prepararDatosPersonal(req.body || {}, existente)
    const dup = await Personal.existeDuplicado(datos, id)
    if (dup) {
      const etiquetas = {
        ci: `La Cédula de Identidad "${dup.valor}" ya pertenece a otro funcionario.`,
        rda: `El código RDA "${dup.valor}" ya pertenece a otro funcionario.`,
        item: `El ítem presupuestario "${dup.valor}" ya pertenece a otro funcionario.`,
      }
      throw new AppError(etiquetas[dup.campo], 409, { code: 'DUPLICATE_PERSONAL' })
    }

    const actualizado = await Personal.update(id, datos)
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Gestión de Personal',
      accion: 'UPDATE',
      descripcion: `Actualización de datos de ${actualizado.nombres} ${actualizado.apellido_paterno} (ID: ${id}, CI: ${actualizado.ci}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(200).json({
      ok: true,
      message: 'Funcionario actualizado correctamente.',
      data: actualizado,
    })
  } catch (err) {
    return next(err)
  }
}

PersonalController.updateEstado = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de funcionario debe ser un entero positivo.', 400)
    }

    const nuevoEstado = String(req.body?.estado_laboral || '').trim()
    if (!ESTADOS_VALIDOS.has(nuevoEstado)) {
      throw new AppError('Estado laboral inválido. Valores permitidos: Activo, Licencia, Baja Lógica.', 400)
    }

    const existente = await Personal.getById(id)
    if (!existente) {
      throw new AppError('Funcionario no encontrado.', 404)
    }

    const actualizado = await Personal.updateEstado(id, nuevoEstado)
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Gestión de Personal',
      accion: 'UPDATE',
      descripcion: `Cambio de estado laboral de ${actualizado.nombres} ${actualizado.apellido_paterno} (ID: ${id}) de '${existente.estado_laboral}' a '${nuevoEstado}'.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: nuevoEstado === 'Baja Lógica' ? 'Advertencia' : 'Info',
    })

    return res.status(200).json({
      ok: true,
      message: 'Estado laboral actualizado correctamente.',
      data: actualizado,
    })
  } catch (err) {
    return next(err)
  }
}

PersonalController.remove = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de funcionario debe ser un entero positivo.', 400)
    }

    if (Number(req.user.id_personal) === id) {
      throw new AppError('No puede dar de baja su propia ficha en sesión activa.', 400)
    }

    const existente = await Personal.getById(id)
    if (!existente) {
      throw new AppError('No se encontró el funcionario a dar de baja.', 404)
    }

    if (String(existente.estado_laboral || '').toLowerCase().includes('baja')) {
      throw new AppError('El funcionario ya se encuentra en estado de Baja Lógica.', 409, {
        code: 'ALREADY_INACTIVE',
      })
    }

    const resultado = await Personal.darBajaLogica(id)

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Gestión de Personal',
      accion: 'UPDATE',
      descripcion: `Baja lógica aplicada a ${existente.nombres} ${existente.apellido_paterno} (ID: ${id}). Horarios y cuenta vinculada inactivados sin borrado físico.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      modo: resultado.modo,
      usuariosInactivados: resultado.usuariosInactivados,
      message: 'Baja lógica aplicada al funcionario correctamente.',
      data: resultado.personal,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = PersonalController
