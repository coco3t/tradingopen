/// GPU buffer that is reused across frames and only reallocated when the payload outgrows it.
///
/// Growth is geometric (next power of two), so after warm-up the steady state performs no GPU or
/// CPU allocations: each frame is a single `queue.write_buffer` into the existing buffer.
pub struct GrowableBuffer {
    buffer: wgpu::Buffer,
    capacity: u64,
    usage: wgpu::BufferUsages,
    label: &'static str,
}

impl GrowableBuffer {
    const MIN_CAPACITY: u64 = 256;

    pub fn new(
        device: &wgpu::Device,
        label: &'static str,
        usage: wgpu::BufferUsages,
        initial_capacity: u64,
    ) -> Self {
        let usage = usage | wgpu::BufferUsages::COPY_DST;
        let capacity = Self::round_capacity(initial_capacity);
        let buffer = Self::create(device, label, usage, capacity);
        Self {
            buffer,
            capacity,
            usage,
            label,
        }
    }

    #[inline]
    fn round_capacity(bytes: u64) -> u64 {
        // Keep COPY_BUFFER_ALIGNMENT (4) alignment and a sane floor.
        bytes
            .max(Self::MIN_CAPACITY)
            .next_power_of_two()
            .max(wgpu::COPY_BUFFER_ALIGNMENT)
    }

    fn create(
        device: &wgpu::Device,
        label: &'static str,
        usage: wgpu::BufferUsages,
        capacity: u64,
    ) -> wgpu::Buffer {
        device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(label),
            size: capacity,
            usage,
            mapped_at_creation: false,
        })
    }

    /// Uploads `data`, growing the GPU buffer first if needed. Returns `true` if it was reallocated.
    pub fn write(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, data: &[u8]) -> bool {
        let len = data.len() as u64;
        let mut grew = false;
        if len > self.capacity {
            self.capacity = Self::round_capacity(len);
            self.buffer = Self::create(device, self.label, self.usage, self.capacity);
            grew = true;
            log::debug!("{} grew to {} bytes", self.label, self.capacity);
        }
        if len == 0 {
            return grew;
        }
        // write_buffer requires a size that is a multiple of COPY_BUFFER_ALIGNMENT.
        let aligned = len - len % wgpu::COPY_BUFFER_ALIGNMENT;
        if aligned > 0 {
            queue.write_buffer(&self.buffer, 0, &data[..aligned as usize]);
        }
        if aligned < len {
            let mut tail = [0u8; 4];
            let rem = (len - aligned) as usize;
            tail[..rem].copy_from_slice(&data[aligned as usize..]);
            queue.write_buffer(&self.buffer, aligned, &tail);
        }
        grew
    }

    #[inline]
    pub fn buffer(&self) -> &wgpu::Buffer {
        &self.buffer
    }

    #[inline]
    pub fn capacity(&self) -> u64 {
        self.capacity
    }
}

/// Creates a fixed-size uniform buffer plus a single-entry bind group layout/bind group for it.
pub fn create_uniform_binding(
    device: &wgpu::Device,
    label: &'static str,
    size: u64,
    visibility: wgpu::ShaderStages,
) -> (wgpu::Buffer, wgpu::BindGroupLayout, wgpu::BindGroup) {
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some(label),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: wgpu::BufferSize::new(size),
            },
            count: None,
        }],
    });
    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout: &layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: buffer.as_entire_binding(),
        }],
    });
    (buffer, layout, bind_group)
}
