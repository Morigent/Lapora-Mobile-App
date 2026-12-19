import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { LoginDto, RegisterDto, UpdatePreferencesDto } from './auth.dto';
import { AuthService } from './auth.service';
import { type AuthenticatedRequest, JwtAuthGuard } from './jwt.guard';

@ApiTags('0. Authentication & User Preferences')
@Controller('api/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Daftar akun warga baru dan terbitkan token JWT' })
  @ApiResponse({ status: 201, description: 'Akun berhasil dibuat.' })
  @ApiResponse({ status: 409, description: 'Email atau nomor telepon sudah terdaftar.' })
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Masuk dengan email dan kata sandi' })
  @ApiResponse({ status: 200, description: 'Login berhasil, token JWT diterbitkan.' })
  @ApiResponse({ status: 401, description: 'Email atau kata sandi tidak cocok.' })
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Ambil profil pengguna dari token JWT aktif' })
  @ApiResponse({ status: 200, description: 'Profil pengguna aktif.' })
  @ApiResponse({ status: 401, description: 'Token tidak valid atau kedaluwarsa.' })
  me(@Req() req: AuthenticatedRequest) {
    return this.authService.getProfile(req.user.id);
  }

  @Patch('preferences')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Perbarui preferensi privasi & notifikasi akun' })
  @ApiResponse({ status: 200, description: 'Preferensi berhasil diperbarui.' })
  updatePreferences(
    @Req() req: AuthenticatedRequest,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.authService.updatePreferences(req.user.id, dto);
  }
}
