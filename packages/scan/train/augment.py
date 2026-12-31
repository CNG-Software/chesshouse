"""What print, paper and a phone do to a board, on the GPU. Boards come in as 640x640 (a square of
margin all round) and leave as the reader sees them: 256x256, 0..1."""

import math

import torch
import torch.nn.functional as F


def uniform(n, low, high, device):
    return low + (high - low) * torch.rand(n, device=device)


def blur(x, sigma):
    """(N, 1, H, W), one sigma a picture."""
    r, n = 4, len(x)
    t = torch.arange(-r, r + 1, device=x.device).float()
    k = torch.exp(-(t**2) / (2 * sigma.view(-1, 1) ** 2 + 1e-6))
    k = k / k.sum(1, keepdim=True)
    y = F.pad(x.transpose(0, 1), (r, r, r, r), mode="replicate")
    y = F.conv2d(y, k.view(n, 1, 1, -1), groups=n)
    return F.conv2d(y, k.view(n, 1, -1, 1), groups=n).transpose(0, 1)


def smooth(n, coarse, size, device):
    """Slow random waves, about -2..2."""
    noise = torch.randn(n, 1, coarse, coarse, device=device)
    return F.interpolate(noise, size=(size, size), mode="bicubic", align_corners=False)


def spread(x, amount):
    """Ink that ran (> 0) or wore away (< 0), up to about a pixel of 64 a square."""
    dark, light = -F.max_pool2d(-x, 3, 1, 1), F.max_pool2d(x, 3, 1, 1)
    a = amount.view(-1, 1, 1, 1)
    return torch.where(a > 0, x + (dark - x) * a, x + (light - x) * -a)


def crop(x, jitter, warp):
    """Where the finder put the corners, within `jitter` of a square, on a page that isn't flat."""
    count, d, n = len(x), x.device, 512
    corners = torch.tensor([[-1.0, -1], [1, -1], [1, 1], [-1, 1]], device=d) * 0.8
    corners = corners + torch.randn(count, 4, 2, device=d) * jitter * 0.2
    corners = corners + torch.randn(count, 1, 2, device=d) * jitter * 0.2
    t = (torch.arange(n, device=d) + 0.5) / n
    v, u = torch.meshgrid(t, t, indexing="ij")
    w = torch.stack([(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v], -1).view(1, n * n, 4)
    grid = (w @ corners).view(count, n, n, 2)
    waves = smooth(count * 2, 9, n, d).view(count, 2, n, n).permute(0, 2, 3, 1)
    grid = grid + waves * warp * 0.2
    y = F.grid_sample(x, grid, mode="bilinear", padding_mode="border", align_corners=False)
    return F.avg_pool2d(y, 2)


def shot(x, hard):
    """(N, 1, 256, 256) at 0..1 -> the same photographed or scanned."""
    n, d = len(x), x.device
    one = lambda low, high: uniform(n, low, high, d).view(-1, 1, 1, 1)
    some = lambda share: (torch.rand(n, device=d) < share).view(-1, 1, 1, 1)
    sigma = uniform(n, 0.05, 1.15 * hard, d)
    x = blur(x, sigma * some(0.7).view(-1) + 0.05)
    # Ink and paper of any grey, but for a quarter that keep the scan's own.
    low = x.amin((2, 3), keepdim=True)
    high = x.flatten(1).kthvalue(int(256 * 256 * 0.9), 1).values.view(-1, 1, 1, 1)
    level = ((x - low) / (high - low).clamp(min=0.1)).clamp(0, 1.15)
    keep, ink = some(0.25), one(0, 0.38) * some(0.7)
    paper = one(0.5, 1.0)
    x = torch.where(keep, x, ink * paper + level * (paper - ink * paper))
    x = x.clamp(1e-3, 1.2) ** torch.exp(torch.randn(n, 1, 1, 1, device=d) * 0.18)
    # Light from one side, a page not evenly lit, noise.
    t = torch.linspace(-0.5, 0.5, 256, device=d)
    side = 1 + one(-0.35, 0.35) * t.view(1, 1, 1, -1) + one(-0.35, 0.35) * t.view(1, 1, -1, 1)
    x = x * side * (1 + smooth(n, 5, 256, d) * one(0, 0.06))
    x = x + smooth(n, 64, 256, d) * one(0, 0.02) + torch.randn_like(x) * one(0, 0.035)
    return x.clamp(0, 1)


def old(boards):
    """Real old print, (N, 640, 640) at 0..255, made worse in the ways old print goes wrong."""
    x = boards.float()[:, None] / 255
    n, d = len(x), x.device
    some = lambda share: torch.rand(n, device=d) < share
    x = spread(x, uniform(n, -0.7, 0.9, d) * some(0.6))
    x = spread(x, uniform(n, -0.4, 0.6, d) * some(0.3))
    x = crop(x, 0.035, 0.012)
    # Ink that failed or blotted in places.
    m = smooth(n, 48, 256, d)
    a = (uniform(n, 0, 0.45, d) * some(0.3)).view(-1, 1, 1, 1)
    x = x + (1 - x) * a * ((m - 0.9) * 2).clamp(0, 1)
    x = x * (1 - a * ((-1.1 - m) * 2).clamp(0, 1))
    return shot(x, 1.0)[:, 0]


class Modern:
    """Boards drawn with the app's own piece sets, on dark squares of every kind."""

    def __init__(self, raw, sets, device):  # raw: pieces.mjs's (sets * 12, 128, 128, 2)
        p = (raw.float().to(device) / 255).view(-1, 12, 128, 128, 2)[sets]
        self.gray, self.alpha, self.sets, self.device = p[..., 0], p[..., 1], len(sets), device

    def odd(self, gray, alpha):
        """The same pieces bent, mirrored and in other tones: shapes that no set here has."""
        n, d = len(gray), self.device
        m = n * 12
        gray, alpha = gray.reshape(m, 1, 128, 128), alpha.reshape(m, 1, 128, 128)
        t = (torch.arange(128, device=d) + 0.5) / 64 - 1
        v, u = torch.meshgrid(t, t, indexing="ij")
        flow = torch.stack([u, v], -1)[None].repeat(m, 1, 1, 1)
        flow[..., 0] *= torch.where(torch.rand(m, 1, 1, device=d) < 0.3, -1.0, 1.0)
        bend = torch.randn(m, 2, 5, 5, device=d)
        bend = F.interpolate(bend, size=(128, 128), mode="bicubic", align_corners=False)
        stretch = 1 + torch.randn(m, 1, 1, 2, device=d) * 0.12
        flow = flow * stretch
        flow = flow + bend.permute(0, 2, 3, 1) * uniform(m, 0, 0.16, d).view(-1, 1, 1, 1)
        a = F.grid_sample(alpha, flow, align_corners=False)[:, 0]
        v = F.grid_sample(gray * alpha, flow, align_corners=False)[:, 0] / a.clamp(min=1e-3)
        low = uniform(m, 0, 0.3, d).view(-1, 1, 1)
        high = uniform(m, 0.72, 1, d).view(-1, 1, 1)
        v = low + v.clamp(0, 1) * (high - low)
        return v.view(n, 12, 128, 128), a.view(n, 12, 128, 128)

    def draw(self, n, odd):
        d, size = self.device, 640
        one = lambda low, high: uniform(n, low, high, d).view(-1, 1, 1)
        chance = lambda share: torch.rand(n, 1, 1, device=d) < share
        line = torch.arange(8, device=d)
        dark = (line[:, None] + line) % 2 == 1
        filled = torch.rand(n, 64, device=d) < 0.45
        lab = torch.where(filled, torch.randint(1, 13, (n, 64), device=d), 0)

        # Squares: hatched, or two flat greys.
        t = torch.arange(size, device=d).float()
        yy, xx = torch.meshgrid(t, t, indexing="ij")
        angle, period = one(0, math.pi), one(5, 14)
        phase = ((xx * torch.cos(angle) + yy * torch.sin(angle)) / period) % 1
        hatch = (phase > one(0.15, 0.6)).float()
        hatch = hatch * (1 - one(0, 0.25)) + one(0, 0.2)
        light = one(0.62, 1)
        grey = one(0.25, 0.8) * light
        hatched = chance(0.45)
        dark_square = torch.where(hatched, hatch.clamp(0, 1), grey.expand(n, size, size))
        light_square = torch.where(hatched, torch.ones_like(light), light)

        def cells(v):  # (N, 8, 8) -> over the picture, 0 on the margin
            v = F.pad(v.view(n, 1, 8, 8).float(), (1, 1, 1, 1))
            return v.repeat_interleave(64, 2).repeat_interleave(64, 3)[:, 0]

        inside = F.pad(torch.ones(512, 512, device=d), (64,) * 4)
        outside = one(0, 1) * chance(0.5)
        outside = torch.where(chance(0.6), torch.ones_like(outside), outside)
        is_dark = cells(dark.expand(n, 8, 8))
        x = torch.where(is_dark > 0, dark_square, light_square.expand(n, size, size))
        x = x * inside + outside * (1 - inside)
        # A highlighted square or two, as on a screen.
        lit = (torch.rand(n, 64, device=d) < 0.03).view(n, 8, 8) & chance(0.3)
        x = x * (1 - cells(lit) * 0.15)

        # Pieces, one set a board.
        which = torch.randint(0, self.sets, (n,), device=d)
        scale = uniform(n, 0.8, 1.05, d)
        gray, alpha = self.gray[which], self.alpha[which]
        if odd:
            gray, alpha = self.odd(gray, alpha)
        gray = torch.cat([torch.zeros_like(gray[:, :1]), gray], 1)
        alpha = torch.cat([torch.zeros_like(alpha[:, :1]), alpha], 1)
        move = torch.zeros(n, 2, 3, device=d)
        move[:, 0, 0] = 1 / scale
        move[:, 1, 1] = 1 / scale * uniform(n, 0.95, 1.05, d)
        move[:, :, 2] = torch.randn(n, 2, device=d) * 0.02
        grid = F.affine_grid(move, (n, 13, 64, 64), align_corners=False)
        sized = lambda v: F.grid_sample(F.avg_pool2d(v, 2), grid, align_corners=False)
        a = sized(alpha)
        v = sized(gray * alpha) / a.clamp(min=1e-3)
        index = lab.view(n, 64, 1, 1).expand(-1, -1, 64, 64)

        def placed(q):
            q = torch.gather(q, 1, index).view(n, 8, 8, 64, 64).permute(0, 1, 3, 2, 4)
            return F.pad(q.reshape(n, 512, 512), (64,) * 4)

        a, v = placed(a), placed(v)
        x = x * (1 - a) + v.clamp(0, 1) * a

        frame = torch.zeros(size, size, device=d)
        frame[60:64, 60:580] = frame[576:580, 60:580] = 1
        frame[60:580, 60:64] = frame[60:580, 576:580] = 1
        x = torch.where((frame > 0) & chance(0.5), one(0, 0.3).expand_as(x), x)
        return x[:, None], lab

    def __call__(self, n, hard=1.0, odd=False):
        d = self.device
        x, lab = self.draw(n, odd)
        printed = (torch.rand(n, device=d) < 0.4).view(-1, 1, 1, 1)
        x = torch.where(printed, spread(x, uniform(n, -0.5, 0.7, d)), x)
        y = crop(x, 0.035 * hard, 0.008)
        z = shot(y, hard)
        clean = (torch.rand(n, device=d) < 0.3).view(-1, 1, 1, 1)
        return torch.where(clean, y.clamp(0, 1), z)[:, 0], lab
