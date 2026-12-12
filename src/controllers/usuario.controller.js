// Controlador CRUD de cuentas por correo (relación 1:1 con personal), claves temporales y baja lógica.
const bcrypt = require('bcryptjs')
const Usuario = require('../models/Usuario')
const Personal = require('../models/Personal')
const Auditoria = require('../models/Auditoria')
const mailService = require('../services/mail.service')
const { generarClaveTemporal } = require('../utils/passwordUtils')
const { AppError } = require('../middlewares/error.middleware')

const UsuarioController = {}

const ESTADOS_VALIDOS = new Set(['Activo', 'Suspendido', 'Inactivo'])
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function parsePositiveInt(val) {
  const n = Number(val)
  return Number.isInteger(n) && n > 0 ? n : null
}

function normalizarCorreo(valor) {
  return String(valor || '')
    .trim()
    .toLowerCase()
}

function esCorreoValido(valor) {
  return Boolean(valor) && valor.length <= 120 && EMAIL_REGEX.test(valor)
}

UsuarioController.getAll = async (req, res, next) => {
  try {
    const { q = '', rol = '', estado = '' } = req.query
    const usuarios = await Usuario.getAll({ q, rol, estado })
    return res.status(200).json({ ok: true, data: usuarios })
  } catch (err) {
    return next(err)
  }
}

UsuarioController.getById = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de usuario debe ser un entero positivo.', 400)
    }

    const usuario = await Usuario.getById(id)
    if (!usuario) {
      throw new AppError('Cuenta de usuario no encontrada.', 404)
    }

    return res.status(200).json({ ok: true, data: usuario })
  } catch (err) {
    return next(err)
  }
}

UsuarioController.create = async (req, res, next) => {
  try {
    const idPersonal = parsePositiveInt(req.body?.id_personal)
    const idRol = parsePositiveInt(req.body?.id_rol)
    const nombreUsuario = normalizarCorreo(
      req.body?.nombre_usuario || req.body?.correo || req.body?.email || req.body?.username,
    )
    const claveRecibida = String(
      req.body?.clave ?? req.body?.password ?? req.body?.contrasena ?? '',
    ).trim()
    // Si no llega clave explícita, genera una temporal criptográfica de un solo uso.
    const clavePlana = claveRecibida || generarClaveTemporal()
    const estado = String(req.body?.estado || 'Activo').trim()

    if (!idPersonal) {
      throw new AppError('Debe seleccionar un funcionario válido de la nómina de personal.', 400)
    }
    if (!idRol) {
      throw new AppError('Debe asignar un rol institucional válido.', 400)
    }
    if (!esCorreoValido(nombreUsuario)) {
      throw new AppError(
        'Debe ingresar un correo electrónico válido (máximo 120 caracteres).',
        400,
      )
    }
    if (claveRecibida && clavePlana.length < 6) {
      throw new AppError('La contraseña inicial debe tener al menos 6 caracteres.', 400)
    }
    if (!ESTADOS_VALIDOS.has(estado)) {
      throw new AppError('Estado de cuenta inválido. Valores permitidos: Activo, Suspendido, Inactivo.', 400)
    }

    const persona = await Personal.getById(idPersonal)
    if (!persona) {
      throw new AppError('El funcionario seleccionado no existe en la nómina.', 404)
    }
    if (persona.estado_laboral === 'Baja Lógica') {
      throw new AppError(
        'No se puede crear una cuenta para un funcionario que se encuentra en Baja Lógica.',
        400,
      )
    }

    const rol = await Usuario.existeRol(idRol)
    if (!rol) {
      throw new AppError('El rol seleccionado no existe en el catálogo de seguridad.', 400)
    }

    if (await Usuario.existeUsername(nombreUsuario)) {
      throw new AppError(`El correo electrónico "${nombreUsuario}" ya está registrado en el sistema.`, 409, {
        code: 'DUPLICATE_USERNAME',
      })
    }

    if (await Usuario.existePersonalAsignado(idPersonal)) {
      throw new AppError('El funcionario seleccionado ya tiene una cuenta de usuario asignada.', 409, {
        code: 'DUPLICATE_PERSONAL_ACCOUNT',
      })
    }

    const contrasenaHash = await bcrypt.hash(clavePlana, 10)
    const creado = await Usuario.create({
      id_personal: idPersonal,
      id_rol: idRol,
      nombre_usuario: nombreUsuario,
      contrasenaHash,
      estado,
      debe_cambiar_contrasena: 1,
    })

    const nombreFuncionario = [persona.nombres, persona.apellido_paterno, persona.apellido_materno]
      .filter(Boolean)
      .join(' ')
      .trim()

    const envioCorreo = await mailService.enviarCredencialesCuenta({
      destinatario: creado.nombre_usuario,
      nombreFuncionario,
      rol: rol.nombre_rol,
      claveTemporal: clavePlana,
      tipo: 'creacion',
    })

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Seguridad y Usuarios',
      accion: 'INSERT',
      descripcion: `Creación de cuenta '${creado.nombre_usuario}' para ${nombreFuncionario} (ID Personal: ${idPersonal}) con rol ${rol.nombre_rol}. Envío de correo: ${envioCorreo.enviado ? 'exitoso' : 'respaldo manual'}.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(201).json({
      ok: true,
      message: envioCorreo.enviado
        ? 'Cuenta creada y credenciales enviadas por correo electrónico.'
        : 'Cuenta creada correctamente.',
      data: creado,
      notificacion_correo: {
        enviado: envioCorreo.enviado,
        motivo: envioCorreo.motivo || null,
        detalle: envioCorreo.detalle || null,
        enlace_login: envioCorreo.enlace_login,
      },
      respaldo_credenciales: envioCorreo.enviado
        ? null
        : {
            correo: creado.nombre_usuario,
            clave_temporal: clavePlana,
            enlace_login: envioCorreo.enlace_login,
          },
    })
  } catch (err) {
    return next(err)
  }
}

UsuarioController.update = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de usuario debe ser un entero positivo.', 400)
    }

    const existente = await Usuario.getById(id)
    if (!existente) {
      throw new AppError('No se encontró la cuenta de usuario a actualizar.', 404)
    }

    const nombreUsuario =
      req.body?.nombre_usuario !== undefined ||
      req.body?.correo !== undefined ||
      req.body?.email !== undefined ||
      req.body?.username !== undefined
        ? normalizarCorreo(
            req.body?.nombre_usuario || req.body?.correo || req.body?.email || req.body?.username,
          )
        : existente.nombre_usuario
    const idRol =
      req.body?.id_rol !== undefined ? parsePositiveInt(req.body.id_rol) : existente.id_rol
    const estado =
      req.body?.estado !== undefined ? String(req.body.estado).trim() : existente.estado

    if (!esCorreoValido(nombreUsuario)) {
      throw new AppError(
        'Debe ingresar un correo electrónico válido (máximo 120 caracteres).',
        400,
      )
    }
    if (!idRol) {
      throw new AppError('Debe especificar un rol institucional válido.', 400)
    }
    if (!ESTADOS_VALIDOS.has(estado)) {
      throw new AppError('Estado inválido. Valores permitidos: Activo, Suspendido, Inactivo.', 400)
    }

    const rol = await Usuario.existeRol(idRol)
    if (!rol) {
      throw new AppError('El rol seleccionado no existe.', 400)
    }

    // Impide que el administrador se degrade o inhabilite su propia cuenta en sesión activa.
    if (Number(req.user.id_usuario) === id && estado !== 'Activo') {
      throw new AppError('No puede suspender ni inactivar su propia cuenta en sesión activa.', 400)
    }

    if (Number(req.user.id_usuario) === id && rol.nombre_rol !== 'Administrador') {
      throw new AppError('No puede retirar el rol Administrador de su propia cuenta en sesión.', 400)
    }

    if (estado === 'Activo' && existente.personal?.estado_laboral === 'Baja Lógica') {
      throw new AppError(
        'No se puede activar la cuenta porque el funcionario vinculado está en Baja Lógica. Reactive primero su ficha en Docentes y Personal.',
        409,
        { code: 'PERSONAL_INACTIVE' },
      )
    }

    if (await Usuario.existeUsername(nombreUsuario, id)) {
      throw new AppError(
        `El correo electrónico "${nombreUsuario}" ya se encuentra utilizado por otra cuenta.`,
        409,
        { code: 'DUPLICATE_USERNAME' },
      )
    }

    const actualizado = await Usuario.update(id, {
      nombre_usuario: nombreUsuario,
      id_rol: idRol,
      estado,
    })

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Seguridad y Usuarios',
      accion: 'UPDATE',
      descripcion: `Actualización de cuenta '${actualizado.nombre_usuario}' (ID: ${id}, Rol: ${rol.nombre_rol}, Estado: ${estado}).`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Info',
    })

    return res.status(200).json({
      ok: true,
      message: 'Cuenta de usuario actualizada correctamente.',
      data: actualizado,
    })
  } catch (err) {
    return next(err)
  }
}

UsuarioController.updateEstado = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de usuario debe ser un entero positivo.', 400)
    }

    const nuevoEstado = String(req.body?.estado || '').trim()
    if (!ESTADOS_VALIDOS.has(nuevoEstado)) {
      throw new AppError('Estado inválido. Valores permitidos: Activo, Suspendido, Inactivo.', 400)
    }

    if (Number(req.user.id_usuario) === id && nuevoEstado !== 'Activo') {
      throw new AppError('No puede suspender ni inactivar su propia cuenta en sesión activa.', 400)
    }

    const existente = await Usuario.getById(id)
    if (!existente) {
      throw new AppError('Cuenta de usuario no encontrada.', 404)
    }

    if (nuevoEstado === 'Activo' && existente.personal?.estado_laboral === 'Baja Lógica') {
      throw new AppError(
        'No se puede activar la cuenta porque el funcionario vinculado está en Baja Lógica. Reactive primero su ficha en Docentes y Personal.',
        409,
        { code: 'PERSONAL_INACTIVE' },
      )
    }

    const actualizado = await Usuario.updateEstado(id, nuevoEstado)
    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Seguridad y Usuarios',
      accion: 'UPDATE',
      descripcion: `Cambio de estado del usuario '${existente.nombre_usuario}' (ID: ${id}) de '${existente.estado}' a '${nuevoEstado}'.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: nuevoEstado === 'Activo' ? 'Info' : 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      message: `Estado de cuenta actualizado a '${nuevoEstado}'.`,
      data: actualizado,
    })
  } catch (err) {
    return next(err)
  }
}

UsuarioController.resetPassword = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de usuario debe ser un entero positivo.', 400)
    }

    const claveRecibida = String(
      req.body?.nueva_clave ?? req.body?.clave ?? req.body?.password ?? req.body?.contrasena ?? '',
    ).trim()
    const nuevaClave = claveRecibida || generarClaveTemporal()
    if (claveRecibida && nuevaClave.length < 6) {
      throw new AppError('La nueva contraseña debe tener al menos 6 caracteres.', 400)
    }

    const existente = await Usuario.getById(id)
    if (!existente) {
      throw new AppError('No se encontró la cuenta para restablecer la contraseña.', 404)
    }

    const nuevoHash = await bcrypt.hash(nuevaClave, 10)
    await Usuario.updatePassword(id, nuevoHash, 1)

    const nombreFuncionario = [existente.nombres, existente.apellidos]
      .filter(Boolean)
      .join(' ')
      .trim()

    const envioCorreo = await mailService.enviarCredencialesCuenta({
      destinatario: existente.nombre_usuario,
      nombreFuncionario: nombreFuncionario || existente.nombre_usuario,
      rol: existente.rol?.nombre_rol || 'Usuario',
      claveTemporal: nuevaClave,
      tipo: 'restablecimiento',
    })

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Seguridad y Usuarios',
      accion: 'PASSWORD_RESET',
      descripcion: `Restablecimiento de contraseña para la cuenta '${existente.nombre_usuario}' (ID: ${id}). Envío de correo: ${envioCorreo.enviado ? 'exitoso' : 'respaldo manual'}.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      message: envioCorreo.enviado
        ? 'Contraseña restablecida y enviada por correo electrónico.'
        : 'Contraseña restablecida correctamente.',
      notificacion_correo: {
        enviado: envioCorreo.enviado,
        motivo: envioCorreo.motivo || null,
        detalle: envioCorreo.detalle || null,
        enlace_login: envioCorreo.enlace_login,
      },
      respaldo_credenciales: envioCorreo.enviado
        ? null
        : {
            correo: existente.nombre_usuario,
            clave_temporal: nuevaClave,
            enlace_login: envioCorreo.enlace_login,
          },
    })
  } catch (err) {
    return next(err)
  }
}

UsuarioController.remove = async (req, res, next) => {
  try {
    const id = parsePositiveInt(req.params.id)
    if (!id) {
      throw new AppError('El identificador de usuario debe ser un entero positivo.', 400)
    }

    if (Number(req.user.id_usuario) === id) {
      throw new AppError('No puede dar de baja su propia cuenta de usuario en sesión activa.', 400)
    }

    const existente = await Usuario.getById(id)
    if (!existente) {
      throw new AppError('No se encontró la cuenta de usuario para dar de baja.', 404)
    }

    if (String(existente.estado || '').toLowerCase() === 'inactivo') {
      throw new AppError(
        'La cuenta de usuario ya se encuentra en estado Inactivo (baja lógica).',
        409,
        { code: 'ALREADY_INACTIVE' },
      )
    }

    // Baja logica obligatoria: nunca se elimina fisicamente de t_usuario
    const inactivado = await Usuario.darBajaLogica(id)

    await Auditoria.registrarEvento({
      id_usuario: req.user.id_usuario,
      modulo: 'Seguridad y Usuarios',
      accion: 'UPDATE',
      descripcion: `Baja lógica aplicada a la cuenta '${existente.nombre_usuario}' (ID: ${id}). Estado actualizado a 'Inactivo' sin borrado físico.`,
      ip_origen: Auditoria.obtenerIpCliente(req),
      nivel_severidad: 'Advertencia',
    })

    return res.status(200).json({
      ok: true,
      modo: 'baja_logica',
      message: 'Baja lógica aplicada a la cuenta de usuario correctamente.',
      data: inactivado,
    })
  } catch (err) {
    return next(err)
  }
}

module.exports = UsuarioController
